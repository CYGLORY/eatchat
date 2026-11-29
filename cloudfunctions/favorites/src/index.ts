import { createHash, randomUUID } from 'node:crypto';
import cloud from 'wx-server-sdk';
import type { FavoriteEntry, FavoriteStatus } from '../../../miniprogram/models/favorite';
import { createCollectionNamespace } from '../../shared/collection-namespace';
import { readEnvironmentKind } from '../../shared/environment';
import { CloudFunctionError } from '../../shared/errors';
import type { FavoritesDataSource } from './favorites-data-source';
import { handleFavorites } from './handler';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });
const database = cloud.database();

function collectionName(name: 'favorites' | 'stores'): string {
  return createCollectionNamespace(readEnvironmentKind(process.env.APP_ENV_KIND)).collection(name);
}

interface QueryResult {
  data: unknown[];
}

interface SetResult {
  _id: string;
  errMsg: string;
  stats: { updated: number; created: number };
}

interface RemoveResult {
  errMsg: string;
  stats: { removed: number };
}

function unavailable(): CloudFunctionError {
  return new CloudFunctionError('UNAVAILABLE', '收藏服务暂时不可用');
}

function isQueryResult(value: unknown): value is QueryResult {
  return typeof value === 'object' && value !== null && 'data' in value && Array.isArray(value.data);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isSetResult(value: unknown, id: string): value is SetResult {
  if (!isPlainRecord(value) || value._id !== id || typeof value.errMsg !== 'string') return false;
  const stats = value.stats;
  return isPlainRecord(stats) && isNonNegativeInteger(stats.updated) && isNonNegativeInteger(stats.created);
}

function isRemoveResult(value: unknown): value is RemoveResult {
  if (!isPlainRecord(value) || typeof value.errMsg !== 'string') return false;
  const stats = value.stats;
  return isPlainRecord(stats) && isNonNegativeInteger(stats.removed);
}

async function readQuery(query: { get(): Promise<unknown> | void | string }): Promise<QueryResult> {
  try {
    const result = await query.get();
    if (!isQueryResult(result)) throw unavailable();
    return result;
  } catch {
    throw unavailable();
  }
}

async function writeQuery(
  work: () => Promise<unknown> | unknown,
  isValid: (value: unknown) => boolean
): Promise<void> {
  try {
    const result = await work();
    if (!isValid(result)) throw unavailable();
  } catch {
    throw unavailable();
  }
}

function favoriteEntries(result: QueryResult): FavoriteEntry[] {
  return result.data.map((item) => {
    if (!item || typeof item !== 'object' || typeof Reflect.get(item, 'storeId') !== 'string') {
      throw unavailable();
    }
    const status = Reflect.get(item, 'status');
    return {
      storeId: Reflect.get(item, 'storeId') as string,
      status: status === 'visited' ? 'visited' : 'want'
    };
  });
}

function favoriteDocId(ownerId: string, storeId: string): string {
  return createHash('sha256').update(`${ownerId}:${storeId}`).digest('hex');
}

function upsertFavorite(
  ownerId: string,
  storeId: string,
  status: FavoriteStatus
): Promise<void> {
  const id = favoriteDocId(ownerId, storeId);
  return writeQuery(
    () => database.collection(collectionName('favorites')).doc(id).set({
      data: { ownerId, storeId, status, createdAt: database.serverDate() }
    }),
    (result) => isSetResult(result, id)
  );
}

const source: FavoritesDataSource = {
  async listByOwnerId(ownerId) {
    const result = await readQuery(
      database.collection(collectionName('favorites')).where({ ownerId }).orderBy('createdAt', 'desc')
    );
    return favoriteEntries(result);
  },
  async listLegacyByOpenId(openId) {
    const result = await readQuery(
      database.collection(collectionName('favorites')).where({ openId }).orderBy('createdAt', 'desc')
    );
    return favoriteEntries(result);
  },
  async getPublishedStore(storeId) {
    const result = await readQuery(
      database.collection(collectionName('stores')).where({ _id: storeId, status: 'published' }).limit(1)
    );
    if (result.data.length === 0) return false;
    if (result.data.length !== 1) throw unavailable();
    const document = result.data[0];
    if (!isPlainRecord(document) || document._id !== storeId || document.status !== 'published') {
      throw unavailable();
    }
    return true;
  },
  async set(ownerId, storeId, favorite, status) {
    if (favorite) {
      await upsertFavorite(ownerId, storeId, status);
      return;
    }
    const id = favoriteDocId(ownerId, storeId);
    await writeQuery(
      () => database.collection(collectionName('favorites')).where({ _id: id, ownerId, storeId }).remove(),
      isRemoveResult
    );
  },
  async setStatus(ownerId, storeId, status) {
    // upsert：兼容旧版（openId）收藏——哈希记录在合并时优先，从而状态生效
    await upsertFavorite(ownerId, storeId, status);
  },
  async deleteLegacyByOpenId(openId, storeId) {
    await writeQuery(
      () => database.collection(collectionName('favorites')).where({ openId, storeId }).remove(),
      isRemoveResult
    );
  }
};

export const main = (event: unknown) => handleFavorites(
  event,
  { openId: cloud.getWXContext().OPENID, requestId: randomUUID() },
  source
);

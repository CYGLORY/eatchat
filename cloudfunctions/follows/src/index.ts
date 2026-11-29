import { createHash, randomUUID } from 'node:crypto';
import cloud from 'wx-server-sdk';
import { createCollectionNamespace } from '../../shared/collection-namespace';
import { readEnvironmentKind } from '../../shared/environment';
import { CloudFunctionError } from '../../shared/errors';
import type { FollowsDataSource } from './follows-data-source';
import { handleFollows } from './handler';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });
const database = cloud.database();

function collectionName(name: 'followers' | 'bloggers'): string {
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
  return new CloudFunctionError('UNAVAILABLE', '关注服务暂时不可用');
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

function followedBloggerIds(result: QueryResult): string[] {
  return result.data.map((item) => {
    if (!item || typeof item !== 'object' || typeof Reflect.get(item, 'bloggerId') !== 'string') {
      throw unavailable();
    }
    return Reflect.get(item, 'bloggerId') as string;
  });
}

/** 文档 ID 由 ownerId 与 bloggerId 派生，保证同一关系只有一条记录（幂等）。 */
function followDocId(ownerId: string, bloggerId: string): string {
  return createHash('sha256').update(`${ownerId}:${bloggerId}`).digest('hex');
}

const source: FollowsDataSource = {
  async listByOwnerId(ownerId) {
    const result = await readQuery(
      database.collection(collectionName('followers')).where({ ownerId }).orderBy('createdAt', 'desc')
    );
    return followedBloggerIds(result);
  },
  async getPublishedBlogger(bloggerId) {
    const result = await readQuery(
      database.collection(collectionName('bloggers')).where({ _id: bloggerId, status: 'published' }).limit(1)
    );
    if (result.data.length === 0) return false;
    if (result.data.length !== 1) throw unavailable();
    const document = result.data[0];
    if (!isPlainRecord(document) || document._id !== bloggerId || document.status !== 'published') {
      throw unavailable();
    }
    return true;
  },
  async set(ownerId, bloggerId, following) {
    const id = followDocId(ownerId, bloggerId);
    if (following) {
      // 用 set 覆盖写入：重复关注同一位博主不会产生第二条记录
      await writeQuery(
        () => database.collection(collectionName('followers')).doc(id).set({
          data: { ownerId, bloggerId, createdAt: database.serverDate() }
        }),
        (result) => isSetResult(result, id)
      );
      return;
    }
    await writeQuery(
      () => database.collection(collectionName('followers')).where({ _id: id, ownerId, bloggerId }).remove(),
      isRemoveResult
    );
  }
};

export const main = (event: unknown) => handleFollows(
  event,
  { openId: cloud.getWXContext().OPENID, requestId: randomUUID() },
  source
);

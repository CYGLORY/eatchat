import { randomUUID } from 'node:crypto';
import cloud from 'wx-server-sdk';
import { createCollectionNamespace } from '../../shared/collection-namespace';
import { readEnvironmentKind } from '../../shared/environment';
import { CloudFunctionError } from '../../shared/errors';
import {
  formatDisplayId,
  handleProfile,
  isValidDisplayId,
  monthlyEditCount,
  nextMonthStart,
  trimEditTimestamps,
  type ProfileDataSource,
  type StoredProfile
} from './handler';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });
const database = cloud.database();

function usersCollectionName(): string {
  return createCollectionNamespace(readEnvironmentKind(process.env.APP_ENV_KIND)).collection('users');
}

function favoritesCollectionName(): string {
  return createCollectionNamespace(readEnvironmentKind(process.env.APP_ENV_KIND)).collection('favorites');
}

function systemMetaCollectionName(): string {
  return createCollectionNamespace(readEnvironmentKind(process.env.APP_ENV_KIND)).collection('system_meta');
}

/** 显示 ID 序号计数器：固定 _id，值 `seq` 表示“最后已分配的序号”。 */
const DISPLAY_ID_SEQ_DOC_ID = 'user_display_id_seq';

/** 事务对象能力（与项目既有 bootstrap 事务用法保持一致：只按 _id 读写，不做事务内查询）。 */
interface ProfileTransaction {
  collection(name: string): {
    doc(id: string): {
      get(): Promise<unknown>;
      set(value: { data: Record<string, unknown> }): Promise<unknown>;
    };
  };
}

interface QueryResult {
  data: unknown[];
}

interface SetResult {
  _id: string;
  errMsg: string;
  stats: { updated: number; created: number };
}

function unavailable(): CloudFunctionError {
  return new CloudFunctionError('UNAVAILABLE', '资料服务暂时不可用');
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

function parseProfile(value: unknown): StoredProfile {
  if (!value || typeof value !== 'object') throw unavailable();
  const nickname = Reflect.get(value, 'nickname');
  const avatarPath = Reflect.get(value, 'avatarPath');
  const createdAt = Reflect.get(value, 'createdAt');
  const updatedAt = Reflect.get(value, 'updatedAt');
  if (
    typeof nickname !== 'string' ||
    typeof avatarPath !== 'string' ||
    typeof createdAt !== 'number' || !Number.isFinite(createdAt) ||
    typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)
  ) {
    throw unavailable();
  }
  const displayId = Reflect.get(value, 'displayId');
  if (displayId !== undefined && !isValidDisplayId(displayId)) throw unavailable();

  /**
   * `editTimestamps` **必须回读**。
   *
   * 曾经在这里漏掉它，导致「读旧值 → 追加 → 写回」的配额计数每次都被重置：
   * 每次保存读到的都是空数组，于是永远只写进 1 条时间戳，
   * 表现为「第一次修改后剩余次数永久停在 2 次」。
   * 非数字项直接丢弃，避免脏数据把配额算错。
   */
  const rawTimestamps = Reflect.get(value, 'editTimestamps');
  const editTimestamps = Array.isArray(rawTimestamps)
    ? rawTimestamps.filter((item): item is number => typeof item === 'number' && Number.isFinite(item))
    : [];

  return {
    nickname,
    avatarPath,
    createdAt,
    updatedAt,
    ...(displayId === undefined ? {} : { displayId }),
    ...(editTimestamps.length === 0 ? {} : { editTimestamps })
  };
}

/** 读取事务内 `document.get` 的结果数据；文档不存在时返回 null。 */
export function readTransactionDocument(value: unknown): unknown | null {
  if (!isPlainRecord(value) || typeof value.errMsg !== 'string') throw unavailable();
  if (value.errMsg === 'document.get:ok') {
    return Object.prototype.hasOwnProperty.call(value, 'data') ? value.data : null;
  }
  // 文档不存在：CloudBase 返回 document.get 失败 + errCode -502004
  if (value.errCode === -502004) return null;
  throw unavailable();
}

/**
 * 尽力而为地读取事务内文档：把**任何**读取失败都当作“文档不存在”。
 *
 * 仅用于补号路径：CloudBase 对“事务内读取不存在的文档”是返回 `errCode: -502004`
 * 还是直接抛异常，本仓库无法在本地验证（`@cloudbase/manager-node` 的 database 是
 * `DatabaseService`，不含客户端 SDK）。这里按最坏情况处理，确保**补号永不把
 * 资料读取变成失败**——最差只是这次补不到号，下次访问再试。
 *
 * 不要把它用于“新建资料”路径：那里若把真实故障误判为“不存在”会覆盖已有资料。
 */
async function tryReadTransactionDocument(
  read: () => Promise<unknown>
): Promise<unknown | null> {
  try {
    return readTransactionDocument(await read());
  } catch {
    return null;
  }
}

/** 读取计数器序号；未初始化或字段异常时返回 0（表示尚未分配过）。 */
export function parseSequence(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (!isPlainRecord(value)) throw unavailable();
  const seq = Reflect.get(value, 'seq');
  if (seq === undefined) return 0;
  if (!isNonNegativeInteger(seq)) throw unavailable();
  return seq;
}

/**
 * 在事务内分配下一个显示 ID：读计数器 → +1 → 写回计数器，并返回带 displayId 的资料。
 * 与资料写入同处一个事务，靠事务冲突重试避免并发重号。
 */
async function allocateDisplayId(
  transaction: ProfileTransaction,
  profile: StoredProfile
): Promise<StoredProfile> {
  const meta = transaction.collection(systemMetaCollectionName());
  const seqDoc = readTransactionDocument(await meta.doc(DISPLAY_ID_SEQ_DOC_ID).get());
  const nextSeq = parseSequence(seqDoc) + 1;
  const displayId = formatDisplayId(nextSeq);
  if (!isValidDisplayId(displayId)) throw unavailable();
  const seqResult = await meta.doc(DISPLAY_ID_SEQ_DOC_ID).set({
    data: { seq: nextSeq, updatedAt: profile.updatedAt }
  });
  if (!isSetResult(seqResult, DISPLAY_ID_SEQ_DOC_ID)) throw unavailable();
  return { ...profile, displayId };
}

async function findProfile(condition: Record<string, unknown>): Promise<StoredProfile | null> {
  try {
    const result = await database.collection(usersCollectionName()).where(condition).limit(1).get();
    if (!isQueryResult(result)) throw unavailable();
    if (result.data.length === 0) return null;
    if (result.data.length !== 1) throw unavailable();
    return parseProfile(result.data[0]);
  } catch {
    throw unavailable();
  }
}

async function findFavoriteStoreIds(condition: Record<string, unknown>): Promise<string[]> {
  try {
    const result = await database.collection(favoritesCollectionName()).where(condition).get();
    if (!isQueryResult(result)) throw unavailable();
    return result.data.map((item) => {
      if (!item || typeof item !== 'object' || typeof Reflect.get(item, 'storeId') !== 'string') {
        throw unavailable();
      }
      return Reflect.get(item, 'storeId') as string;
    });
  } catch {
    throw unavailable();
  }
}

const source: ProfileDataSource = {
  async getByOwnerId(ownerId) {
    return findProfile({ _id: ownerId, ownerId });
  },
  async getLegacyByOpenId(openId) {
    return findProfile({ _id: openId, openId });
  },
  async initialize(ownerId, profile) {
    try {
      const result = await database.collection(usersCollectionName()).doc(ownerId).set({ data: { ownerId, ...profile } });
      if (!isSetResult(result, ownerId)) throw unavailable();
      return profile;
    } catch {
      throw unavailable();
    }
  },
  async update(ownerId, profile) {
    try {
      const result = await database.collection(usersCollectionName()).doc(ownerId).set({ data: { ownerId, ...profile } });
      if (!isSetResult(result, ownerId)) throw unavailable();
    } catch {
      throw unavailable();
    }
  },
  async initializeWithDisplayId(ownerId, openId, profile) {
    try {
      return await database.runTransaction(async (transaction: ProfileTransaction) => {
        const users = transaction.collection(usersCollectionName());

        // 已存在资料（并发或另一台设备已初始化）→ 直接返回既有资料，不消耗序号
        const existing = readTransactionDocument(await users.doc(ownerId).get());
        if (existing !== null) return parseProfile(existing);
        const legacy = readTransactionDocument(await users.doc(openId).get());
        if (legacy !== null) return parseProfile(legacy);

        const stored = await allocateDisplayId(transaction, profile);
        const setResult = await users.doc(ownerId).set({ data: { ownerId, ...stored } });
        if (!isSetResult(setResult, ownerId)) throw unavailable();
        return stored;
      });
    } catch {
      throw unavailable();
    }
  },
  async updateWithQuota(ownerId, openId, changes, limit, now) {
    try {
      return await database.runTransaction(async (transaction: ProfileTransaction) => {
        const users = transaction.collection(usersCollectionName());

        // 配额必须与写入同处一个事务：并发提交若各自读到"还剩 1 次"就会双双通过
        const hashedDoc = readTransactionDocument(await users.doc(ownerId).get());
        const legacyDoc = hashedDoc === null
          ? readTransactionDocument(await users.doc(openId).get())
          : null;
        if (hashedDoc === null && legacyDoc === null) return null;

        const current = parseProfile(hashedDoc ?? legacyDoc);
        if (monthlyEditCount(current, now) >= limit) {
          return { status: 'quota_exceeded' as const, resetAt: nextMonthStart(now) };
        }

        const updated: StoredProfile = {
          ...current,
          ...changes,
          updatedAt: now,
          editTimestamps: trimEditTimestamps([...(current.editTimestamps ?? []), now])
        };
        // 老用户可能只有 legacy(openId) 文档，此时原地更新，不新建哈希文档
        const isLegacy = hashedDoc === null;
        const documentId = isLegacy ? openId : ownerId;
        const setResult = await users.doc(documentId).set({
          data: isLegacy ? { openId, ...updated } : { ownerId, ...updated }
        });
        if (!isSetResult(setResult, documentId)) throw unavailable();
        return { status: 'updated' as const, profile: updated };
      });
    } catch {
      throw unavailable();
    }
  },
  async backfillDisplayId(ownerId, openId) {
    try {
      return await database.runTransaction(async (transaction: ProfileTransaction) => {
        const users = transaction.collection(usersCollectionName());

        // 补齐路径用容错读取：读不到就视为不存在，绝不因此让资料读取失败
        const hashedDoc = await tryReadTransactionDocument(() => users.doc(ownerId).get());
        const legacyDoc = hashedDoc === null
          ? await tryReadTransactionDocument(() => users.doc(openId).get())
          : null;
        const documentId = hashedDoc !== null ? ownerId : (legacyDoc !== null ? openId : null);
        if (documentId === null) return null;

        const current = parseProfile(hashedDoc ?? legacyDoc);
        if (isValidDisplayId(current.displayId)) return current;

        const stored = await allocateDisplayId(transaction, current);
        const setResult = await users.doc(documentId).set({
          data: documentId === ownerId
            ? { ownerId, ...stored }
            : { openId, ...stored }
        });
        if (!isSetResult(setResult, documentId)) throw unavailable();
        return stored;
      });
    } catch {
      throw unavailable();
    }
  },
  async listFavoriteStoreIds(ownerId, openId) {
    const [byOwnerId, byOpenId] = await Promise.all([
      findFavoriteStoreIds({ ownerId }),
      findFavoriteStoreIds({ openId })
    ]);
    return [...new Set([...byOwnerId, ...byOpenId])];
  }
};

export const main = (event: unknown) => handleProfile(
  event,
  { openId: cloud.getWXContext().OPENID, requestId: randomUUID() },
  source
);

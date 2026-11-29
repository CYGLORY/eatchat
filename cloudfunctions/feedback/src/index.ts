import { randomUUID } from 'node:crypto';
import cloud from 'wx-server-sdk';
import { createCollectionNamespace } from '../../shared/collection-namespace';
import { readEnvironmentKind } from '../../shared/environment';
import { CloudFunctionError } from '../../shared/errors';
import { parseStoreFeedbackDocument, toStoreFeedback } from '../../shared/feedback-documents';
import type { StoreFeedbackDataSource } from './feedback-data-source';
import { handleFeedback } from './handler';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });
const database = cloud.database();

function collectionName(name: 'store_feedback' | 'stores'): string {
  return createCollectionNamespace(readEnvironmentKind(process.env.APP_ENV_KIND)).collection(name);
}

interface QueryResult {
  data: unknown[];
}

interface CountResult {
  total: number;
}

interface SetResult {
  _id: string;
  errMsg: string;
  stats: { updated: number; created: number };
}

function unavailable(): CloudFunctionError {
  return new CloudFunctionError('UNAVAILABLE', '反馈服务暂时不可用');
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isQueryResult(value: unknown): value is QueryResult {
  return isPlainRecord(value) && 'data' in value && Array.isArray(value.data);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isSetResult(value: unknown, id: string): value is SetResult {
  if (!isPlainRecord(value) || value._id !== id || typeof value.errMsg !== 'string') return false;
  const stats = value.stats;
  return isPlainRecord(stats) && isNonNegativeInteger(stats.updated) && isNonNegativeInteger(stats.created);
}

function isCountResult(value: unknown): value is CountResult {
  return isPlainRecord(value) && isNonNegativeInteger(value.total);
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

async function readCount(query: { count(): Promise<unknown> | void | string }): Promise<number> {
  try {
    const result = await query.count();
    if (!isCountResult(result)) throw unavailable();
    return result.total;
  } catch {
    throw unavailable();
  }
}

const source: StoreFeedbackDataSource = {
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
  async submit(document) {
    try {
      const { _id, ...data } = document;
      const result = await database.collection(collectionName('store_feedback')).doc(_id).set({ data });
      if (!isSetResult(result, _id)) throw unavailable();
    } catch {
      throw unavailable();
    }
  },
  async listByOwnerIdHash(ownerIdHash) {
    const result = await readQuery(
      database.collection(collectionName('store_feedback'))
        .where({ ownerIdHash })
        .orderBy('createdAt', 'desc')
    );
    return result.data.map((item) => toStoreFeedback(parseStoreFeedbackDocument(item)));
  },
  async countByOwnerIdHash(ownerIdHash, since) {
    const collection = database.collection(collectionName('store_feedback'));
    const total = await readCount(collection.where({ ownerIdHash }));
    // handledAt 仅存在于已处理记录；gt(since) 天然排除待处理项
    const unread = await readCount(
      collection.where({ ownerIdHash, handledAt: database.command.gt(since) })
    );
    return { total, unread };
  }
};

export const main = (event: unknown) => handleFeedback(
  event,
  { openId: cloud.getWXContext().OPENID, requestId: randomUUID() },
  source
);

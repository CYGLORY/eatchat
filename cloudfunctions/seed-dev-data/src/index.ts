import { randomUUID } from 'node:crypto';
import cloud from 'wx-server-sdk';
import { createCollectionNamespace } from '../../shared/collection-namespace';
import { readEnvironmentKind } from '../../shared/environment';
import { CloudFunctionError } from '../../shared/errors';
import { parseSystemEnvironmentMeta } from '../../shared/system-documents';
import type { EnvironmentKind } from '../../shared/types';
import { handleSeed, type SeedDataSource } from './handler';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });
const database = cloud.database();

function collectionName(name: 'stores' | 'bloggers' | 'system_meta'): string {
  return createCollectionNamespace(readEnvironmentKind(process.env.APP_ENV_KIND)).collection(name);
}

interface QueryResult {
  data: unknown[];
}

function isQueryResult(value: unknown): value is QueryResult {
  return typeof value === 'object' && value !== null && 'data' in value && Array.isArray(value.data);
}

function unavailable(): CloudFunctionError {
  return new CloudFunctionError('UNAVAILABLE', '测试数据服务暂时不可用');
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isSetResult(value: unknown, id: string): boolean {
  if (!isPlainRecord(value) || value._id !== id || typeof value.errMsg !== 'string') return false;
  const stats = value.stats;
  return isPlainRecord(stats) && isNonNegativeInteger(stats.updated) && isNonNegativeInteger(stats.created);
}

async function readStoredEnvironmentKind(): Promise<EnvironmentKind | null> {
  try {
    const result = await database.collection(collectionName('system_meta')).where({ _id: 'environment' }).limit(2).get();
    if (!isQueryResult(result) || result.data.length > 1) {
      throw unavailable();
    }
    if (result.data.length === 0) {
      return null;
    }
    return parseSystemEnvironmentMeta(result.data[0]).kind;
  } catch {
    throw unavailable();
  }
}

async function upsert<T extends { _id: string }>(collection: string, values: readonly T[]): Promise<number> {
  for (const { _id, ...data } of values) {
    try {
      const result = await database.collection(collection).doc(_id).set({ data });
      if (!isSetResult(result, _id)) {
        throw unavailable();
      }
    } catch {
      throw unavailable();
    }
  }
  return values.length;
}

const source: SeedDataSource = {
  getEnvironmentKind: readStoredEnvironmentKind,
  upsertStores: (values) => upsert(collectionName('stores'), values),
  upsertBloggers: (values) => upsert(collectionName('bloggers'), values)
};

export const main = (event: unknown) => handleSeed(
  event,
  { openId: cloud.getWXContext().OPENID, requestId: randomUUID() },
  source,
  process.env
);

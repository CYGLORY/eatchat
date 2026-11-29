import type { Blogger, BloggerQuery } from '../../../models/blogger';
import type { Store, StoreQuery } from '../../../models/store';
import type { VisitVideo, VisitVideoQuery } from '../../../models/visit-video';
import type { CloudCaller } from '../../cloud/cloud-caller';
import type {
  BloggerDetailFeed,
  CatalogRepository,
  HomeFeed,
  StoreDetailFeed
} from '../contracts';
import { RepositoryError } from '../errors';

interface PageResult<T> { items: T[]; page: number; pageSize: number; hasMore: boolean; }

function invalidData(): never {
  throw new RepositoryError('INVALID_DATA', '云端返回数据格式异常');
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) invalidData();
  return value as Record<string, unknown>;
}

function exactKeys(record: Record<string, unknown>, allowed: readonly string[]): void {
  const keys = Object.keys(record);
  if (keys.length !== allowed.length || keys.some((key) => !allowed.includes(key))) invalidData();
}

function requiredText(record: Record<string, unknown>, key: string, maximumLength: number): string {
  const value = record[key];
  if (typeof value !== 'string' || value.length === 0 || value.length > maximumLength) invalidData();
  return value;
}

function requiredId(record: Record<string, unknown>, key: string): string {
  const value = requiredText(record, key, 100);
  if (!/^[a-z0-9-]+$/i.test(value)) invalidData();
  return value;
}

function nonNegativeInteger(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) invalidData();
  return value;
}

function parseVisitVideo(value: unknown): VisitVideo {
  const record = asRecord(value);
  const baseKeys = [
    'id', 'platform', 'bvid', 'sourceUrl', 'coverPath', 'bloggerId', 'storeIds',
    'status', 'revision', 'createdAt', 'updatedAt'
  ] as const;
  const sourceFieldNames = ['title', 'viewCount', 'publishedAt'] as const;
  const sourceFieldCount = sourceFieldNames.filter((field) => record[field] !== undefined).length;
  if (sourceFieldCount !== 0 && sourceFieldCount !== sourceFieldNames.length) invalidData();
  exactKeys(record, sourceFieldCount === 0 ? baseKeys : [...baseKeys, ...sourceFieldNames]);
  const bvid = requiredText(record, 'bvid', 12);
  if (!/^BV[0-9A-Za-z]{10}$/.test(bvid)
    || record.platform !== 'bilibili'
    || record.status !== 'published') {
    invalidData();
  }
  const id = requiredId(record, 'id');
  const sourceUrl = requiredText(record, 'sourceUrl', 500);
  if (id !== `video-bilibili-${bvid}`
    || sourceUrl !== `https://www.bilibili.com/video/${bvid}`) {
    invalidData();
  }
  if (!Array.isArray(record.storeIds)
    || record.storeIds.length === 0
    || record.storeIds.length > 100
    || record.storeIds.some((item) => typeof item !== 'string' || !/^[a-z0-9-]+$/i.test(item))
    || new Set(record.storeIds).size !== record.storeIds.length) {
    invalidData();
  }
  const sourceFields: Partial<Pick<VisitVideo, 'title' | 'viewCount' | 'publishedAt'>> =
    sourceFieldCount === 0
      ? {}
      : {
          title: requiredText(record, 'title', 200),
          viewCount: nonNegativeInteger(record, 'viewCount'),
          publishedAt: nonNegativeInteger(record, 'publishedAt')
        };
  return {
    id,
    platform: 'bilibili',
    bvid,
    sourceUrl,
    coverPath: requiredText(record, 'coverPath', 500),
    ...sourceFields,
    bloggerId: requiredId(record, 'bloggerId'),
    storeIds: [...record.storeIds] as string[],
    status: 'published',
    revision: nonNegativeInteger(record, 'revision'),
    createdAt: nonNegativeInteger(record, 'createdAt'),
    updatedAt: nonNegativeInteger(record, 'updatedAt')
  };
}

function parseVisitVideoPage(value: unknown): PageResult<VisitVideo> {
  const record = asRecord(value);
  exactKeys(record, ['items', 'page', 'pageSize', 'hasMore']);
  if (!Array.isArray(record.items) || typeof record.hasMore !== 'boolean') invalidData();
  const page = nonNegativeInteger(record, 'page');
  const pageSize = nonNegativeInteger(record, 'pageSize');
  if (page < 1 || pageSize < 1 || pageSize > 20) invalidData();
  return {
    items: record.items.map(parseVisitVideo),
    page,
    pageSize,
    hasMore: record.hasMore
  };
}

export class CloudCatalogRepository implements CatalogRepository {
  private readonly listStoresCache = new Map<string, { data: Store[]; expiresAt: number }>();
  private readonly CACHE_TTL_MS = 120_000;

  constructor(private readonly caller: CloudCaller) {}

  private cacheKey(query: StoreQuery): string {
    return JSON.stringify(query, Object.keys(query).sort());
  }

  private getCached(key: string): Store[] | null {
    const entry = this.listStoresCache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.listStoresCache.delete(key);
      return null;
    }
    return entry.data;
  }

  private setCache(key: string, data: Store[]): void {
    this.listStoresCache.set(key, { data, expiresAt: Date.now() + this.CACHE_TTL_MS });
  }

  async listStores(query: StoreQuery = {}): Promise<Store[]> {
    const key = this.cacheKey(query);
    const cached = this.getCached(key);
    if (cached) return cached;
    const result = (await this.caller.call('catalog', { action: 'listStores', query }) as PageResult<Store>).items;
    this.setCache(key, result);
    return result;
  }
  getStore(id: string): Promise<Store> { return this.caller.call('catalog', { action: 'getStore', id }); }
  async listBloggers(query: BloggerQuery = {}): Promise<Blogger[]> {
    return (await this.caller.call('catalog', { action: 'listBloggers', query }) as PageResult<Blogger>).items;
  }
  getBlogger(id: string): Promise<Blogger> { return this.caller.call('catalog', { action: 'getBlogger', id }); }
  async listVisitVideos(query: VisitVideoQuery): Promise<VisitVideo[]> {
    const requestQuery = {
      bloggerId: query.bloggerId,
      ...(query.storeId === undefined ? {} : { storeId: query.storeId }),
      ...(query.page === undefined ? {} : { page: query.page }),
      ...(query.pageSize === undefined ? {} : { pageSize: query.pageSize })
    };
    const value = await this.caller.call('catalog', {
      action: 'listVisitVideos',
      query: requestQuery
    });
    return parseVisitVideoPage(value).items;
  }
  getHomeFeed(query: StoreQuery = {}): Promise<HomeFeed> {
    return this.caller.call('catalog', { action: 'getHomeFeed', query });
  }
  getStoreDetail(id: string): Promise<StoreDetailFeed> {
    return this.caller.call('catalog', { action: 'getStoreDetail', id });
  }
  getBloggerDetail(id: string): Promise<BloggerDetailFeed> {
    return this.caller.call('catalog', { action: 'getBloggerDetail', id });
  }
}

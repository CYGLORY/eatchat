import type { StoreQuery } from '../models/store';
import type { HomeFeed } from './repositories/contracts';

/** 首页聚合数据缓存：冷启动时先渲染缓存再后台刷新，消除首屏白屏等待。 */
const HOME_FEED_CACHE_KEY = 'eat-what:home-feed:v1';
/** 持久化缓存有效期（毫秒）：超过后仍可先展示，但触发后台刷新。 */
const HOME_FEED_CACHE_TTL_MS = 300_000;
/** 内存缓存有效期（毫秒）：用于非默认查询（搜索/城市/本地/距离/定位）。 */
const MEMORY_CACHE_TTL_MS = 120_000;

interface HomeFeedCacheRecord {
  savedAt: number;
  feed: HomeFeed;
}

interface MemoryCacheEntry {
  feed: HomeFeed;
  expiresAt: number;
}

const memoryCache = new Map<string, MemoryCacheEntry>();

function isDefaultQuery(query: StoreQuery): boolean {
  return (
    !query.search &&
    !query.cityName &&
    !query.localOnly &&
    query.sort !== 'distance' &&
    !query.origin
  );
}

function cacheKey(query: StoreQuery): string {
  return JSON.stringify(query, Object.keys(query).sort());
}

function readRecord(): HomeFeedCacheRecord | null {
  try {
    const value = wx.getStorageSync(HOME_FEED_CACHE_KEY) as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const record = value as HomeFeedCacheRecord;
    if (typeof record.savedAt !== 'number' || !Number.isFinite(record.savedAt) || !record.feed) {
      return null;
    }
    return record;
  } catch {
    return null;
  }
}

function getMemoryCache(key: string): HomeFeed | null {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    memoryCache.delete(key);
    return null;
  }
  return entry.feed;
}

function setMemoryCache(key: string, feed: HomeFeed, ttlMs = MEMORY_CACHE_TTL_MS): void {
  memoryCache.set(key, { feed, expiresAt: Date.now() + ttlMs });
}

/** 读取有效缓存：默认查询走持久化，非默认查询走内存缓存。 */
export function readHomeFeedCache(query: StoreQuery): HomeFeed | null {
  const key = cacheKey(query);
  if (isDefaultQuery(query)) {
    return readRecord()?.feed ?? null;
  }
  return getMemoryCache(key);
}

/** 判断缓存是否需要后台刷新。 */
export function homeFeedCacheStale(query: StoreQuery, now = Date.now): boolean {
  const key = cacheKey(query);
  if (isDefaultQuery(query)) {
    const record = readRecord();
    if (record === null) return true;
    return now() - record.savedAt > HOME_FEED_CACHE_TTL_MS;
  }
  const entry = memoryCache.get(key);
  if (!entry) return true;
  return now() > entry.expiresAt;
}

/** 写入缓存：默认查询持久化，非默认查询仅内存。 */
export function writeHomeFeedCache(query: StoreQuery, feed: HomeFeed, now = Date.now): void {
  const key = cacheKey(query);
  if (isDefaultQuery(query)) {
    try {
      const record: HomeFeedCacheRecord = { savedAt: now(), feed };
      wx.setStorageSync(HOME_FEED_CACHE_KEY, record);
    } catch {
      // 存储空间不足或不可用时静默失败
    }
  } else {
    setMemoryCache(key, feed);
  }
}

/** 清除所有内存缓存（如登出/切换账号时调用）。 */
export function clearHomeFeedMemoryCache(): void {
  memoryCache.clear();
}

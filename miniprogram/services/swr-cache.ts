/** SWR 缓存前缀，所有键统一命名空间。 */
const CACHE_PREFIX = 'eat-what:';
/** 默认缓存有效期（毫秒）：5 分钟内不触发后台刷新。 */
const SWR_TTL_MS = 300_000;

interface CacheRecord<T> {
  savedAt: number;
  data: T;
}

/**
 * 读取 SWR 持久化缓存。
 * @param key 缓存键（不含前缀），如 `store-detail:abc`
 * @returns 缓存的数据，不存在或损坏时返回 null
 */
export function readSwrCache<T>(key: string): T | null {
  try {
    const value = wx.getStorageSync(CACHE_PREFIX + key) as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const record = value as CacheRecord<T>;
    if (typeof record.savedAt !== 'number' || !Number.isFinite(record.savedAt) || !record.data) {
      return null;
    }
    return record.data;
  } catch {
    return null;
  }
}

/**
 * 写入 SWR 持久化缓存。
 * @param key 缓存键（不含前缀）
 * @param data 要缓存的数据
 */
export function writeSwrCache<T>(key: string, data: T): void {
  try {
    const record: CacheRecord<T> = { savedAt: Date.now(), data };
    wx.setStorageSync(CACHE_PREFIX + key, record);
  } catch {
    // 存储空间不足或不可用时静默失败
  }
}

/**
 * 判断缓存是否需要后台刷新。
 * @param key 缓存键
 * @param ttlMs 有效期（毫秒），默认 5 分钟
 */
export function isSwrCacheStale(key: string, ttlMs = SWR_TTL_MS): boolean {
  try {
    const value = wx.getStorageSync(CACHE_PREFIX + key) as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return true;
    const record = value as CacheRecord<unknown>;
    if (typeof record.savedAt !== 'number' || !Number.isFinite(record.savedAt)) return true;
    return Date.now() - record.savedAt > ttlMs;
  } catch {
    return true;
  }
}

/** 门店详情缓存键。v2：修复多门店卡片显示（P1 遗留）。 */
export function storeDetailCacheKey(storeId: string): string {
  return `store-detail:v2:${storeId}`;
}

/** 博主列表缓存键。 */
export const BLOGGERS_CACHE_KEY = 'bloggers';

/**
 * 个人资料缓存键。
 *
 * v2：FE-011 上线 CS 编号后，老缓存里的资料**没有 `displayId` 字段**，
 * 而 `loadProfile()` 在缓存未过期时不会刷新，页面会一直显示不出编号。
 * 升版即可让旧缓存自然失效、强制拉一次服务端资料。
 */
export const PROFILE_CACHE_KEY = 'profile:v2';

/** 我的反馈缓存键（「我的」页红点与「我的反馈」页共用）。 */
export const MY_FEEDBACK_CACHE_KEY = 'my-feedback';

/**
 * 博主列表缓存。
 *
 * 列表页已不再展示常去城市，因此不再缓存门店（旧缓存里多出的 `stores` 字段
 * 会被忽略，不需要迁移）。
 */
export interface BloggersCacheData {
  bloggers: import('../models/blogger').Blogger[];
}

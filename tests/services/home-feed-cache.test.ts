import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BLOGGERS } from '../../miniprogram/data/bloggers';
import { STORES } from '../../miniprogram/data/stores';
import type { HomeFeed } from '../../miniprogram/services/repositories/contracts';
import {
  homeFeedCacheStale,
  readHomeFeedCache,
  writeHomeFeedCache
} from '../../miniprogram/services/home-feed-cache';

vi.stubGlobal('wx', {
  getStorageSync: vi.fn(),
  setStorageSync: vi.fn()
});

const feed: HomeFeed = {
  stores: [...STORES],
  bloggers: [...BLOGGERS],
  videos: [],
  favoriteStoreIds: ['store-1'],
  favoriteStatuses: [{ storeId: 'store-1', status: 'want' }]
};

beforeEach(() => {
  vi.mocked(wx.getStorageSync).mockReset();
  vi.mocked(wx.setStorageSync).mockReset();
});

describe('home feed cache', () => {
  it('reads a valid cached home feed for default queries', () => {
    vi.mocked(wx.getStorageSync).mockReturnValue({ savedAt: 1000, feed });
    expect(readHomeFeedCache({})).toEqual(feed);
    expect(readHomeFeedCache({ sort: 'latest' })).toEqual(feed);
  });

  it('never reads or writes caches for personalized queries', () => {
    vi.mocked(wx.getStorageSync).mockReturnValue({ savedAt: 1000, feed });
    expect(readHomeFeedCache({ search: '烤鱼' })).toBeNull();
    expect(readHomeFeedCache({ sort: 'distance' })).toBeNull();
    expect(readHomeFeedCache({ cityName: '成都' })).toBeNull();
    expect(readHomeFeedCache({ localOnly: true })).toBeNull();
    expect(readHomeFeedCache({ origin: { latitude: 30, longitude: 104 } })).toBeNull();

    writeHomeFeedCache({ search: '烤鱼' }, feed);
    writeHomeFeedCache({ sort: 'distance' }, feed);
    expect(wx.setStorageSync).not.toHaveBeenCalled();
  });

  it('ignores malformed or missing cached records', () => {
    vi.mocked(wx.getStorageSync).mockReturnValue(undefined);
    expect(readHomeFeedCache({})).toBeNull();

    vi.mocked(wx.getStorageSync).mockReturnValue({ savedAt: 'bad', feed });
    expect(readHomeFeedCache({})).toBeNull();

    vi.mocked(wx.getStorageSync).mockReturnValue({ savedAt: 1 });
    expect(readHomeFeedCache({})).toBeNull();

    vi.mocked(wx.getStorageSync).mockReturnValue([]);
    expect(readHomeFeedCache({})).toBeNull();
  });

  it('reports staleness based on the saved timestamp and TTL', () => {
    const now = () => 500_000;
    vi.mocked(wx.getStorageSync).mockReturnValue(undefined);
    expect(homeFeedCacheStale({}, now)).toBe(true);

    vi.mocked(wx.getStorageSync).mockReturnValue({ savedAt: 100_000, feed });
    expect(homeFeedCacheStale({}, now)).toBe(true);

    vi.mocked(wx.getStorageSync).mockReturnValue({ savedAt: 250_000, feed });
    expect(homeFeedCacheStale({}, now)).toBe(false);
  });

  it('writes only default query feeds to storage', () => {
    writeHomeFeedCache({}, feed, () => 1234);
    expect(wx.setStorageSync).toHaveBeenCalledWith('eat-what:home-feed:v1', { savedAt: 1234, feed });
  });

  it('tolerates storage failures without throwing', () => {
    vi.mocked(wx.getStorageSync).mockImplementation(() => { throw new Error('storage full'); });
    vi.mocked(wx.setStorageSync).mockImplementation(() => { throw new Error('storage full'); });
    expect(readHomeFeedCache({})).toBeNull();
    expect(() => writeHomeFeedCache({}, feed)).not.toThrow();
    expect(homeFeedCacheStale({})).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { BLOGGERS } from '../../miniprogram/data/bloggers';
import { STORES } from '../../miniprogram/data/stores';
import { VISIT_VIDEOS } from '../../miniprogram/data/visit-videos';
import { deriveHomeStoreCards, deriveHomeStores } from '../../miniprogram/pages/home/home-state';

const CLOUD_ASSET_PREFIX = 'cloud://cloudbase-d8g56garxf565ee8a.636c-cloudbase-d8g56garxf565ee8a-1454002925/eat-what';

describe('deriveHomeStores', () => {
  it('returns all stores for map and stores views', () => {
    expect(deriveHomeStores(STORES, 'stores', []).length).toBe(STORES.length);
    expect(deriveHomeStores(STORES, 'map', []).length).toBe(STORES.length);
  });

  it('returns only local specialties for local view', () => {
    const result = deriveHomeStores(STORES, 'local', []);
    expect(result.length).toBeGreaterThan(0);
    expect(result.every((store) => store.isLocalSpecialty)).toBe(true);
  });

  it('returns favorites in favorite ID order', () => {
    const result = deriveHomeStores(STORES, 'favorites', [
      { storeId: 'store-shenyang-fulong-fast-food-zhongjie', status: 'want' },
      { storeId: 'store-xining-yak-bone-soup', status: 'want' }
    ]);
    expect(result.map((store) => store.id)).toEqual([
      'store-shenyang-fulong-fast-food-zhongjie',
      'store-xining-yak-bone-soup'
    ]);
  });

  it('filters favorites by status (want / visited)', () => {
    const want = deriveHomeStores(STORES, 'favorites', [
      { storeId: 'store-shenyang-fulong-fast-food-zhongjie', status: 'visited' },
      { storeId: 'store-xining-yak-bone-soup', status: 'want' }
    ], 'want');
    expect(want.map((store) => store.id)).toEqual(['store-xining-yak-bone-soup']);

    const visited = deriveHomeStores(STORES, 'favorites', [
      { storeId: 'store-shenyang-fulong-fast-food-zhongjie', status: 'visited' },
      { storeId: 'store-xining-yak-bone-soup', status: 'want' }
    ], 'visited');
    expect(visited.map((store) => store.id)).toEqual(['store-shenyang-fulong-fast-food-zhongjie']);
  });

  it('expands the latest stores view into one card per blogger video', () => {
    const store = STORES.find((item) => item.id === 'store-shenyang-fulong-fast-food-zhongjie')!;
    const cards = deriveHomeStoreCards(
      [store],
      'stores',
      [],
      BLOGGERS,
      VISIT_VIDEOS,
      'latest'
    );

    expect(cards).toHaveLength(4);
    expect(cards.map((item) => item.bloggerId)).toEqual([
      'blogger-bilibili-598747718',
      'blogger-bilibili-33878413',
      'blogger-bilibili-1781681364',
      'blogger-bilibili-403082144'
    ]);
    expect(cards.map((item) => item.coverPath)).toEqual([
      `${CLOUD_ASSET_PREFIX}/videos/video-bilibili-BV17B6iBeEeG.jpg`,
      `${CLOUD_ASSET_PREFIX}/videos/video-bilibili-BV13LHCzmEme.jpg`,
      `${CLOUD_ASSET_PREFIX}/videos/video-bilibili-BV16YTxz3Evq.jpg`,
      `${CLOUD_ASSET_PREFIX}/videos/video-bilibili-BV1eVkgYAEPi.jpg`
    ]);
  });

  it('keeps one card per store outside the latest stores view', () => {
    const store = STORES.find((item) => item.id === 'store-shenyang-fulong-fast-food-zhongjie')!;
    const cards = deriveHomeStoreCards(
      [store],
      'favorites',
      [{ storeId: store.id, status: 'want' }],
      BLOGGERS,
      VISIT_VIDEOS,
      'latest'
    );

    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ id: store.id, coverPath: '' });
    // 一店一卡时也带上门店首个博主的上下文，卡片博主信息区才可跳转博主主页
    expect(cards[0].bloggerId).toBe(store.bloggerIds[0]);
    expect(cards[0].bloggerName).toBeTruthy();
    expect(cards[0].bloggerAvatarPath).toBeTruthy();
  });

  it('carries the blogger avatar and ID so the card blogger row can link to the blogger page', () => {
    const store = STORES.find((item) => item.id === 'store-shenyang-fulong-fast-food-zhongjie')!;
    const cards = deriveHomeStoreCards([store], 'stores', [], BLOGGERS, VISIT_VIDEOS, 'latest');

    expect(cards).toHaveLength(4);
    cards.forEach((card) => {
      const blogger = BLOGGERS.find((item) => item.id === card.bloggerId);
      expect(blogger).toBeDefined();
      expect(card.bloggerAvatarPath).toBe(blogger?.avatarPath);
      expect(card.bloggerName).toBe(blogger?.name);
    });
  });

  it('merges a multi-store video into a single card in the latest stores view', () => {
    const first = STORES.find((item) => item.id === 'store-shenyang-fulong-fast-food-zhongjie')!;
    const second = STORES.find((item) => item.id === 'store-xining-yak-bone-soup')!;
    const blogger = BLOGGERS.find((item) => item.id === 'blogger-bilibili-403082144')!;
    const video = {
      id: 'video-multi',
      platform: 'bilibili' as const,
      bvid: 'BV1MultiSt00',
      sourceUrl: 'https://www.bilibili.com/video/BV1MultiSt00',
      coverPath: '/assets/videos/multi.jpg',
      bloggerId: blogger.id,
      storeIds: [first.id, second.id],
      status: 'published' as const,
      revision: 1,
      createdAt: 1,
      updatedAt: 2
    };
    const twoStores = [
      { ...first, bloggerIds: [blogger.id] },
      { ...second, bloggerIds: [blogger.id] }
    ];

    const cards = deriveHomeStoreCards(
      twoStores,
      'stores',
      [],
      [blogger],
      [video],
      'latest'
    );

    expect(cards).toHaveLength(1);
    expect(cards[0].id).toBe(`${first.id}:${blogger.id}`);
    expect(cards[0].coverPath).toBe('/assets/videos/multi.jpg');
  });

  it('adds a distance label when sorting by distance with an origin', () => {
    const store = STORES.find((item) => item.id === 'store-shenyang-fulong-fast-food-zhongjie')!;
    const origin = { latitude: 23.1291, longitude: 113.2644 };
    const cards = deriveHomeStoreCards(
      [store],
      'stores',
      [],
      BLOGGERS,
      VISIT_VIDEOS,
      'distance',
      origin
    );

    expect(cards).toHaveLength(1);
    expect(cards[0].distanceLabel).toMatch(/^约 \d+(\.\d+)?(m|km)$/);
  });

  it('omits the distance label outside distance sorting', () => {
    const store = STORES.find((item) => item.id === 'store-shenyang-fulong-fast-food-zhongjie')!;
    const origin = { latitude: 23.1291, longitude: 113.2644 };
    const cards = deriveHomeStoreCards(
      [store],
      'stores',
      [],
      BLOGGERS,
      VISIT_VIDEOS,
      'latest',
      origin
    );

    expect(cards).toHaveLength(4);
    expect(cards.every((item) => item.distanceLabel === '')).toBe(true);
  });
});

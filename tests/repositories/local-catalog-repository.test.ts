import { beforeEach, describe, expect, it } from 'vitest';
import { LocalCatalogRepository } from '../../miniprogram/services/repositories/local/local-catalog-repository';

const CLOUD_ASSET_PREFIX = 'cloud://cloudbase-d8g56garxf565ee8a.636c-cloudbase-d8g56garxf565ee8a-1454002925/eat-what';

describe('LocalCatalogRepository', () => {
  let repository: LocalCatalogRepository;

  beforeEach(() => {
    repository = new LocalCatalogRepository();
  });

  it('searches stores across normalized display fields', async () => {
    expect((await repository.listStores({ search: ' 牦牛 ' })).map((item) => item.id)).toEqual([
      'store-xining-yak-bone-soup'
    ]);
  });

  it('returns only local specialties', async () => {
    const stores = await repository.listStores({ localOnly: true });
    expect(stores.length).toBeGreaterThan(0);
    expect(stores.every((item) => item.isLocalSpecialty)).toBe(true);
  });

  it('sorts stores by latest update by default', async () => {
    const stores = await repository.listStores({});
    expect(stores.map((item) => item.updatedAt)).toEqual(
      [...stores].map((item) => item.updatedAt).sort((a, b) => b - a)
    );
  });

  it('sorts stores by distance from an origin', async () => {
    const stores = await repository.listStores({
      sort: 'distance',
      origin: { latitude: 23.1291, longitude: 113.2644 }
    });
    expect(stores[0].id).toBe('store-xining-yak-bone-soup');
  });

  it('falls back to latest when distance has no origin', async () => {
    const stores = await repository.listStores({ sort: 'distance' });
    expect(stores[0].updatedAt).toBe(Math.max(...stores.map((store) => store.updatedAt)));
  });

  it('returns cloned records', async () => {
    const first = await repository.listStores({});
    first[0].tags.push('mutated');
    const second = await repository.listStores({});
    expect(second[0].tags).not.toContain('mutated');
  });

  it('throws a typed error for a missing store', async () => {
    await expect(repository.getStore('missing')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('searches bloggers across name, bio, and regions', async () => {
    expect((await repository.listBloggers({ search: 'JASON' }))[0].id).toBe('blogger-bilibili-403082144');
  });

  it('throws a typed error for a removed virtual blogger', async () => {
    await expect(repository.getBlogger('blogger-new')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('filters bloggers by region and supports region recommendation order', async () => {
    const bloggers = await repository.listBloggers({ region: ['沈阳'], sort: 'region' });
    expect(bloggers.map((item) => item.id)).toEqual([
      'blogger-bilibili-1781681364',
      'blogger-bilibili-403082144',
      'blogger-bilibili-598747718',
      'blogger-bilibili-33878413'
    ]);
  });

  it('matches bloggers that belong to any of the selected regions', async () => {
    const single = await repository.listBloggers({ region: ['上海'] });
    expect(single).toHaveLength(0);
    const multi = await repository.listBloggers({ region: ['上海', '沈阳'], sort: 'region' });
    expect(multi.map((item) => item.id)).toEqual([
      'blogger-bilibili-1781681364',
      'blogger-bilibili-403082144',
      'blogger-bilibili-598747718',
      'blogger-bilibili-33878413'
    ]);
  });

  it('throws a typed error for a missing blogger', async () => {
    await expect(repository.getBlogger('missing')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('returns published visit videos for the requested blogger in latest-first order', async () => {
    const videos = await repository.listVisitVideos({ bloggerId: 'blogger-bilibili-1781681364' });

    expect(videos).toHaveLength(1);
    expect(videos[0]).toMatchObject({
      id: 'video-bilibili-BV16YTxz3Evq',
      bloggerId: 'blogger-bilibili-1781681364',
      storeIds: ['store-shenyang-fulong-fast-food-zhongjie'],
      coverPath: `${CLOUD_ASSET_PREFIX}/videos/video-bilibili-BV16YTxz3Evq.jpg`,
      status: 'published'
    });
  });

  it('filters visit videos by store and returns cloned relations', async () => {
    const videos = await repository.listVisitVideos({
      bloggerId: 'blogger-bilibili-403082144',
      storeId: 'store-shenyang-fulong-fast-food-zhongjie'
    });

    videos[0].storeIds.push('mutated');
    const second = await repository.listVisitVideos({ bloggerId: 'blogger-bilibili-403082144' });
    expect(second[0].storeIds).toEqual(['store-shenyang-fulong-fast-food-zhongjie']);
  });

  it('builds a home feed with stores, bloggers, and related videos', async () => {
    const feed = await repository.getHomeFeed();
    expect(feed.stores.length).toBeGreaterThan(0);
    expect(feed.bloggers.length).toBeGreaterThan(0);
    expect(feed.videos.every((video) => video.status === 'published')).toBe(true);
    expect(feed.videos.every((video) => video.storeIds.some((id) => feed.stores.some((store) => store.id === id)))).toBe(true);
    expect(feed.favoriteStoreIds).toEqual([]);
  });

  it('builds a store detail with its bloggers and store videos', async () => {
    const store = (await repository.listStores())[0];
    const detail = await repository.getStoreDetail(store.id);
    expect(detail.store.id).toBe(store.id);
    expect(detail.bloggers.every((blogger) => store.bloggerIds.includes(blogger.id))).toBe(true);
    expect(detail.videos.every((video) => video.storeIds.includes(store.id))).toBe(true);
  });

  it('builds a blogger detail with its stores and blogger videos', async () => {
    const blogger = (await repository.listBloggers())[0];
    const detail = await repository.getBloggerDetail(blogger.id);
    expect(detail.blogger.id).toBe(blogger.id);
    expect(detail.stores.every((store) => blogger.storeIds.includes(store.id))).toBe(true);
    expect(detail.videos.every((video) => video.bloggerId === blogger.id)).toBe(true);
  });
});

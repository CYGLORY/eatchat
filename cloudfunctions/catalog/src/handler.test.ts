import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BLOGGERS } from '../../../miniprogram/data/bloggers';
import { STORES } from '../../../miniprogram/data/stores';
import { CloudFunctionError } from '../../shared/errors';
import type { Blogger, PageResult, Store, VisitVideo } from '../../shared/types';
import type { CatalogDataSource } from './catalog-data-source';
import { handleCatalog } from './handler';

const cloudHarness = vi.hoisted(() => {
  const state = {
    batches: [] as unknown[][],
    collections: [] as string[],
    whereConditions: [] as Record<string, unknown>[],
    limitValues: [] as number[],
    skipValues: [] as number[],
    regExpOptions: [] as { regexp: string; options?: string }[]
  };
  const query = {
    where(condition: Record<string, unknown>) { state.whereConditions.push(condition); return query; },
    limit(value: number) { state.limitValues.push(value); return query; },
    skip(value: number) { state.skipValues.push(value); return query; },
    async get() { return { data: state.batches.shift() ?? [] }; }
  };
  const database = {
    collection(name: string) { state.collections.push(name); return query; },
    RegExp(options: { regexp: string; options?: string }) { state.regExpOptions.push(options); return options; }
  };
  return {
    state,
    cloud: {
      DYNAMIC_CURRENT_ENV: 'current',
      init() { return undefined; },
      database() { return database; },
      getWXContext() { return { OPENID: 'open-id' }; }
    }
  };
});

vi.mock('wx-server-sdk', () => ({ default: cloudHarness.cloud }));

const { main } = await import('./index');

function createSource(
  stores: Store[],
  bloggers: Blogger[] = [...BLOGGERS],
  visitVideos: VisitVideo[] = [],
  favoriteStoreIds: string[] = []
): CatalogDataSource {
  return {
    async listStoreCandidates() { return [...stores]; },
    async getPublishedStore(id) { return stores.find((value) => value.id === id && value.status === 'published') ?? null; },
    async listBloggerCandidates() { return [...bloggers]; },
    async getPublishedBlogger(id) { return bloggers.find((value) => value.id === id && value.status === 'published') ?? null; },
    async listPublishedVisitVideos(bloggerId) {
      return visitVideos.filter((value) => value.bloggerId === bloggerId && value.status === 'published');
    },
    async listAllPublishedVisitVideos() {
      return visitVideos.filter((value) => value.status === 'published');
    },
    async listBloggersByIds(ids) {
      return bloggers.filter((value) => ids.includes(value.id) && value.status === 'published');
    },
    async listStoresByIds(ids) {
      return stores.filter((value) => ids.includes(value.id) && value.status === 'published');
    },
    async listPublishedVisitVideosByStoreIds(storeIds) {
      return visitVideos.filter((value) => value.status === 'published' && value.storeIds.some((id) => storeIds.includes(id)));
    },
    async listFavoriteEntries() {
      return favoriteStoreIds.map((storeId) => ({ storeId, status: 'want' as const }));
    }
  };
}

const source = createSource([...STORES]);
const sourceWithStatuses = (statuses: Store['status'][]) => createSource(statuses.map((status, index) => ({ ...STORES[index % STORES.length], id: `store-status-${index}`, status })));
const sourceWithStores = (count: number) => createSource(Array.from({ length: count }, (_, index) => ({ ...STORES[index % STORES.length], id: `store-${index}`, status: 'published' as const })));
const sourceThatThrows = (error: Error): CatalogDataSource => ({
  ...createSource([...STORES]),
  async getPublishedStore() { throw error; }
});
const context={requestId:'req'};

function storedStore(index: number): Record<string, unknown> {
  return { ...STORES[index % STORES.length], _id: `stored-store-${index}`, name: `鲁老大.* ${index}`, cityName: STORES[0].cityName, searchText: `鲁老大.* ${index}`, isLocalSpecialty: true, createdAt: 0, updatedAt: 1000 - index };
}

function visitVideo(overrides: Partial<VisitVideo> = {}): VisitVideo {
  return {
    id: 'video-bilibili-BV1F93i6AETB',
    platform: 'bilibili',
    bvid: 'BV1F93i6AETB',
    sourceUrl: 'https://www.bilibili.com/video/BV1F93i6AETB',
    coverPath: 'https://i0.hdslb.com/bfs/archive/cover-1.jpg',
    bloggerId: 'blogger-bilibili-1781681364',
    storeIds: ['store-1'],
    status: 'published',
    revision: 2,
    createdAt: 1,
    updatedAt: 2,
    ...overrides
  };
}

function storedVisitVideo(value: VisitVideo): Record<string, unknown> {
  const { id, ...document } = value;
  return { _id: id, ...document };
}

beforeEach(() => {
  process.env.APP_ENV_KIND = 'test';
  cloudHarness.state.batches = [];
  cloudHarness.state.collections = [];
  cloudHarness.state.whereConditions = [];
  cloudHarness.state.limitValues = [];
  cloudHarness.state.skipValues = [];
  cloudHarness.state.regExpOptions = [];
});

describe('catalog handler',()=>{
  it('searches and paginates stores',async()=>{const result=await handleCatalog({action:'listStores',query:{search:' 牦牛 ',pageSize:99}},context,source);expect(result.ok).toBe(true);expect(result.data).toMatchObject({items:[{id:'store-xining-yak-bone-soup'}],pageSize:20});});
  it('filters local stores and validates sorts',async()=>{const result=await handleCatalog({action:'listStores',query:{localOnly:true}},context,source);expect((result.data as {items:{isLocalSpecialty:boolean}[]}).items.every(v=>v.isLocalSpecialty)).toBe(true);expect((await handleCatalog({action:'listStores',query:{sort:'unknown'}},context,source)).error?.code).toBe('INVALID_ARGUMENT');});
  it('gets stable details and rejects unknown actions',async()=>{expect((await handleCatalog({action:'getBlogger',id:'blogger-bilibili-1781681364'},context,source)).data).toMatchObject({id:'blogger-bilibili-1781681364'});expect((await handleCatalog({action:'nope'},context,source)).error?.code).toBe('INVALID_ARGUMENT');});
  it('requires an origin for distance sorting',async()=>expect((await handleCatalog({action:'listStores',query:{sort:'distance'}},context,source)).error?.code).toBe('INVALID_ARGUMENT'));
  it('never exposes draft or offline records', async () => {
    const result = await handleCatalog({ action: 'listStores', query: {} }, context, sourceWithStatuses(['published', 'draft', 'offline']));
    expect((result.data as PageResult<Store>).items.map((item) => item.status)).toEqual(['published']);
  });
  it('returns unavailable for database failures instead of not found', async () => {
    const source = sourceThatThrows(new Error('database failed'));
    expect((await handleCatalog({ action: 'getStore', id: 'store-1' }, context, source)).error?.code).toBe('UNAVAILABLE');
  });
  it('returns unavailable when a data source reports an invalid stored document', async () => {
    const source = sourceThatThrows(new CloudFunctionError('INVALID_ARGUMENT', '目录文档字段无效：name'));
    expect((await handleCatalog({ action: 'getStore', id: 'store-1' }, context, source)).error?.code).toBe('UNAVAILABLE');
  });
  it('validates detail identifiers before reading catalog data', async () => {
    const unavailableSource = sourceThatThrows(new Error('database failed'));
    expect((await handleCatalog({ action: 'getStore' }, context, unavailableSource)).error?.code).toBe('INVALID_ARGUMENT');
    expect((await handleCatalog({ action: 'getBlogger', id: 'bad id' }, context, unavailableSource)).error?.code).toBe('INVALID_ARGUMENT');
  });
  it('paginates beyond the first database batch', async () => {
    const result = await handleCatalog({ action: 'listStores', query: { page: 6, pageSize: 20 } }, context, sourceWithStores(130));
    expect((result.data as PageResult<Store>).items).toHaveLength(20);
  });
  it('treats search punctuation as text instead of a regular expression', async () => {
    const result = await handleCatalog({ action: 'listStores', query: { search: '老大.*' } }, context, sourceWithStores(10));
    expect((result.data as PageResult<Store>).items).toEqual([]);
  });
  it('reads catalog candidates through 100-record batches with escaped text search', async () => {
    cloudHarness.state.batches = [Array.from({ length: 100 }, (_, index) => storedStore(index)), Array.from({ length: 30 }, (_, index) => storedStore(index + 100))];
    const cityName = STORES[0].cityName;
    const result = await main({ action: 'listStores', query: { cityName, localOnly: true, search: '鲁老大.*', page: 6, pageSize: 20 } });
    expect((result.data as PageResult<Store>).items.map((item) => item.id)).toEqual(Array.from({ length: 20 }, (_, index) => `stored-store-${index + 100}`));
    expect(cloudHarness.state.limitValues).toEqual([100, 100]);
    expect(cloudHarness.state.skipValues).toEqual([0, 100]);
    expect(cloudHarness.state.whereConditions).toEqual([
      expect.objectContaining({ status: 'published', cityName, isLocalSpecialty: true }),
      expect.objectContaining({ status: 'published', cityName, isLocalSpecialty: true })
    ]);
    expect(cloudHarness.state.regExpOptions).toEqual([{ regexp: '鲁老大\\.\\*', options: 'i' }]);
  });
  it('uses only test collections when the deployment environment is test', async () => {
    process.env.APP_ENV_KIND = 'test';
    cloudHarness.state.batches = [[]];

    await main({ action: 'listStores', query: {} });

    expect(cloudHarness.state.collections).toEqual(['test_stores']);
  });
  it('maps a corrupt catalog document to unavailable', async () => {
    cloudHarness.state.batches = [[{ _id: 'broken-store' }]];
    expect((await main({ action: 'listStores', query: {} })).error?.code).toBe('UNAVAILABLE');
  });
  it('never exposes unpublished bloggers or treats empty details as published', async () => {
    const bloggers = ['published', 'draft', 'offline'].map((status, index) => ({ ...BLOGGERS[index % BLOGGERS.length], id: `blogger-status-${index}`, status: status as Blogger['status'] }));
    const result = await handleCatalog({ action: 'listBloggers', query: {} }, context, createSource([...STORES], bloggers));
    expect((result.data as PageResult<Blogger>).items.map((item) => item.status)).toEqual(['published']);
    const emptySource = createSource([], []);
    expect((await handleCatalog({ action: 'getBlogger', id: 'blogger-1' }, context, emptySource)).error?.code).toBe('NOT_FOUND');
    const unpublishedDetailSource: CatalogDataSource = {
      ...emptySource,
      async getPublishedBlogger() { return bloggers[1]; }
    };
    expect((await handleCatalog({ action: 'getBlogger', id: 'blogger-1' }, context, unpublishedDetailSource)).error?.code).toBe('NOT_FOUND');
  });

  it('returns every published visit video for a blogger and filters by store', async () => {
    const videos = [
      visitVideo(),
      visitVideo({
        id: 'video-bilibili-BV1LrKP6pEMT',
        bvid: 'BV1LrKP6pEMT',
        sourceUrl: 'https://www.bilibili.com/video/BV1LrKP6pEMT',
        coverPath: 'https://i0.hdslb.com/bfs/archive/cover-2.jpg',
        updatedAt: 3
      }),
      visitVideo({ id: 'video-draft', status: 'draft', updatedAt: 4 }),
      visitVideo({ id: 'video-offline', status: 'offline', updatedAt: 5 }),
      visitVideo({ id: 'video-other-store', storeIds: ['store-2'], updatedAt: 6 })
    ];
    const videoSource = createSource([...STORES], [...BLOGGERS], videos);

    const result = await handleCatalog({
      action: 'listVisitVideos',
      query: { bloggerId: 'blogger-bilibili-1781681364', storeId: 'store-1' }
    }, context, videoSource);

    expect((result.data as PageResult<VisitVideo>).items.map((item) => item.bvid))
      .toEqual(['BV1LrKP6pEMT', 'BV1F93i6AETB']);
    expect((result.data as PageResult<VisitVideo>).items.every((item) => item.status === 'published'))
      .toBe(true);
  });

  it('validates visit video query identifiers before reading data', async () => {
    const result = await handleCatalog({
      action: 'listVisitVideos',
      query: { bloggerId: 'bad id', unexpected: true }
    }, context, sourceThatThrows(new Error('must not read')));

    expect(result.error?.code).toBe('INVALID_ARGUMENT');
  });

  it('reads published visit videos only from the test namespace', async () => {
    const video = visitVideo();
    cloudHarness.state.batches = [[storedVisitVideo(video)]];

    const result = await main({
      action: 'listVisitVideos',
      query: { bloggerId: video.bloggerId }
    });

    expect((result.data as PageResult<VisitVideo>).items).toEqual([video]);
    expect(cloudHarness.state.collections).toEqual(['test_visit_videos']);
    expect(cloudHarness.state.whereConditions).toEqual([{
      bloggerId: video.bloggerId,
      status: 'published'
    }]);
  });

  it('returns a home feed with stores, bloggers, related videos, and favorites in one call', async () => {
    const targetStoreId = STORES[0].id;
    const videos = [
      visitVideo({ id: 'video-1', storeIds: [targetStoreId], updatedAt: 3 }),
      visitVideo({ id: 'video-other-store', storeIds: ['store-other'], updatedAt: 4 }),
      visitVideo({ id: 'video-draft', status: 'draft', updatedAt: 5 })
    ];
    const homeSource = createSource([...STORES], [...BLOGGERS], videos, [targetStoreId]);

    const result = await handleCatalog({ action: 'getHomeFeed', query: {} }, context, homeSource);

    expect(result.ok).toBe(true);
    const data = result.data as { stores: Store[]; bloggers: Blogger[]; videos: VisitVideo[]; favoriteStoreIds: string[] };
    expect(data.stores.some((store) => store.id === targetStoreId)).toBe(true);
    expect(data.bloggers.every((blogger) => blogger.status === 'published')).toBe(true);
    expect(data.videos.map((video) => video.id)).toEqual(['video-1']);
    expect(data.favoriteStoreIds).toEqual([targetStoreId]);
  });

  it('home feed returns only related bloggers, not the full table', async () => {
    const targetStoreId = STORES[0].id;
    const videos = [visitVideo({ id: 'video-1', storeIds: [targetStoreId], bloggerId: 'blogger-bilibili-1781681364', updatedAt: 3 })];
    const unrelated: Blogger = {
      id: 'blogger-unrelated',
      name: '无关博主',
      bio: '',
      avatarPath: '',
      followerLabel: '',
      regions: [],
      storeIds: [],
      status: 'published',
      revision: 1,
      createdAt: 0,
      updatedAt: 0
    };
    const allBloggers = [...BLOGGERS, unrelated];
    const homeSource = createSource([...STORES], allBloggers, videos, []);
    const result = await handleCatalog({ action: 'getHomeFeed', query: {} }, context, homeSource);
    const data = result.data as { bloggers: Blogger[] };
    const returnedIds = data.bloggers.map((blogger) => blogger.id);
    expect(returnedIds).not.toContain('blogger-unrelated');
    expect(returnedIds.length).toBeLessThan(allBloggers.length);
  });

  it('requires an origin for distance sorting in the home feed', async () => {
    expect((await handleCatalog({ action: 'getHomeFeed', query: { sort: 'distance' } }, context, source)).error?.code).toBe('INVALID_ARGUMENT');
  });

  it('caps the home feed at 20 stores for the list view by default', async () => {
    const result = await handleCatalog({ action: 'getHomeFeed', query: {} }, context, sourceWithStores(25));
    const data = result.data as { stores: Store[] };
    expect(data.stores).toHaveLength(20);
  });

  it('returns every matching store when the map asks for all of them', async () => {
    // 地图要按比例尺做分级聚类，所以必须拿到全量而不是被 pageSize 上限截断到 20
    const result = await handleCatalog({ action: 'getHomeFeed', query: { all: true } }, context, sourceWithStores(25));
    const data = result.data as { stores: Store[] };
    expect(data.stores).toHaveLength(25);
    expect(new Set(data.stores.map((store) => store.id)).size).toBe(25);
  });

  it('keeps all-mode videos limited to the list first screen to bound the payload', async () => {
    const stores = sourceWithStores(25);
    const storeIds = Array.from({ length: 25 }, (_, index) => `store-${index}`);
    const videos = storeIds.map((storeId, index) => visitVideo({ id: `video-${index}`, storeIds: [storeId], updatedAt: index }));
    const videoSource = { ...stores, listPublishedVisitVideosByStoreIds: async (ids: string[]) => videos.filter((video) => video.storeIds.some((id) => ids.includes(id))) };

    const result = await handleCatalog({ action: 'getHomeFeed', query: { all: true } }, context, videoSource);
    const data = result.data as { stores: Store[]; videos: VisitVideo[] };
    expect(data.stores).toHaveLength(25);
    // 只覆盖列表首屏 20 条，避免单次响应体过大
    expect(data.videos.length).toBeLessThanOrEqual(20);
  });

  it('returns every published video when the list needs to page through them', async () => {
    // 「最新」的卡片由「门店 × 视频」展开，只取首屏门店的视频会让翻页翻不出新内容
    const stores = sourceWithStores(25);
    const storeIds = Array.from({ length: 25 }, (_, index) => `store-${index}`);
    const videos = storeIds.map((storeId, index) => visitVideo({ id: `video-${index}`, storeIds: [storeId], status: 'published', updatedAt: index }));
    const drafts = [visitVideo({ id: 'video-draft', storeIds: [storeIds[0]], status: 'draft' })];
    const videoSource = {
      ...stores,
      listAllPublishedVisitVideos: async () => [...videos, ...drafts]
    };

    const result = await handleCatalog({ action: 'getHomeFeed', query: { all: true, allVideos: true } }, context, videoSource);
    const data = result.data as { videos: VisitVideo[] };
    expect(data.videos).toHaveLength(25);
    // draft 不得外泄
    expect(data.videos.some((video) => video.status !== 'published')).toBe(false);
  });

  it('still paginates when all is not requested', async () => {
    const firstPage = await handleCatalog({ action: 'getHomeFeed', query: { page: 1, pageSize: 10 } }, context, sourceWithStores(25));
    const secondPage = await handleCatalog({ action: 'getHomeFeed', query: { page: 2, pageSize: 10 } }, context, sourceWithStores(25));
    const firstIds = (firstPage.data as { stores: Store[] }).stores.map((store) => store.id);
    const secondIds = (secondPage.data as { stores: Store[] }).stores.map((store) => store.id);

    expect(firstIds).toHaveLength(10);
    expect(secondIds).toHaveLength(10);
    // 两页不重叠，说明分页仍然生效（排序默认按 updatedAt，故不假设 id 顺序）
    expect(secondIds.some((id) => firstIds.includes(id))).toBe(false);
  });

  it('returns a store detail with its bloggers, videos, and favorites in one call', async () => {
    const target = STORES[0];
    const videos = [
      visitVideo({ id: 'video-1', bloggerId: 'blogger-bilibili-1781681364', storeIds: [target.id], updatedAt: 3 }),
      visitVideo({ id: 'video-other', storeIds: ['store-other'], updatedAt: 4 })
    ];
    const detailSource = createSource([...STORES], [...BLOGGERS], videos, [target.id]);

    const result = await handleCatalog({ action: 'getStoreDetail', id: target.id }, context, detailSource);

    expect(result.ok).toBe(true);
    const data = result.data as { store: Store; bloggers: Blogger[]; videos: VisitVideo[]; favoriteStoreIds: string[] };
    expect(data.store.id).toBe(target.id);
    expect(data.bloggers.every((blogger) => target.bloggerIds.includes(blogger.id))).toBe(true);
    expect(data.videos.map((video) => video.id)).toEqual(['video-1']);
    expect(data.favoriteStoreIds).toEqual([target.id]);
  });

  it('returns all stores associated with a multi-store video in store detail', async () => {
    const target = STORES[0];
    const otherStore1 = { ...STORES[1], id: 'store-multi-1', status: 'published' as const };
    const otherStore2 = { ...STORES[2], id: 'store-multi-2', status: 'published' as const };
    const videos = [
      visitVideo({ id: 'video-multi', bloggerId: 'blogger-bilibili-1781681364', storeIds: [target.id, otherStore1.id, otherStore2.id], updatedAt: 3 })
    ];
    const detailSource = createSource([target, otherStore1, otherStore2], [...BLOGGERS], videos, []);

    const result = await handleCatalog({ action: 'getStoreDetail', id: target.id }, context, detailSource);

    expect(result.ok).toBe(true);
    const data = result.data as { stores: Store[] };
    const storeIds = data.stores.map((store) => store.id).sort();
    expect(storeIds).toEqual([target.id, otherStore1.id, otherStore2.id].sort());
  });

  it('returns a blogger detail with its stores, videos, and favorites in one call', async () => {
    const target = BLOGGERS[0];
    const videos = [
      visitVideo({ id: 'video-1', bloggerId: target.id, updatedAt: 3 }),
      visitVideo({ id: 'video-other', bloggerId: 'blogger-other', updatedAt: 4 })
    ];
    const detailSource = createSource([...STORES], [...BLOGGERS], videos, [STORES[0].id]);

    const result = await handleCatalog({ action: 'getBloggerDetail', id: target.id }, context, detailSource);

    expect(result.ok).toBe(true);
    const data = result.data as { blogger: Blogger; stores: Store[]; videos: VisitVideo[]; favoriteStoreIds: string[] };
    expect(data.blogger.id).toBe(target.id);
    expect(data.stores.every((store) => target.storeIds.includes(store.id))).toBe(true);
    expect(data.videos.map((video) => video.id)).toEqual(['video-1']);
    expect(data.favoriteStoreIds).toEqual([STORES[0].id]);
  });

  it('rejects unpublished store and blogger details in aggregates', async () => {
    const emptySource = createSource([], []);
    expect((await handleCatalog({ action: 'getStoreDetail', id: 'store-1' }, context, emptySource)).error?.code).toBe('NOT_FOUND');
    expect((await handleCatalog({ action: 'getBloggerDetail', id: 'blogger-1' }, context, emptySource)).error?.code).toBe('NOT_FOUND');
  });
});

import { describe, expect, it } from 'vitest';
import { BLOGGERS } from '../../miniprogram/data/bloggers';
import { STORES } from '../../miniprogram/data/stores';
import {
  buildBloggerVisitVideoCards,
  buildBloggerStoreCards,
  deriveBloggerSpots,
  deriveBloggerView,
  getBloggerDisplay,
  resolveBloggerStores
} from '../../miniprogram/pages/bloggers/blogger-state';
import type { Blogger } from '../../miniprogram/models/blogger';
import type { VisitVideo } from '../../miniprogram/models/visit-video';

const CLOUD_ASSET_PREFIX = 'cloud://cloudbase-d8g56garxf565ee8a.636c-cloudbase-d8g56garxf565ee8a-1454002925/eat-what';

describe('blogger page state', () => {
  it('maps empty business fields to explicit display labels', () => {
    const emptyBlogger: Blogger = {
      id: 'blogger-new',
      name: '新博主',
      bio: '',
      avatarPath: '/assets/avatars/visitor.png',
      followerLabel: '',
      regions: [],
      storeIds: [],
      status: 'published',
      revision: 1,
      createdAt: 1_720_000_700_000,
      updatedAt: 1_720_000_700_000
    };

    expect(getBloggerDisplay(emptyBlogger)).toEqual({
      bioLabel: '资料待完善',
      followerLabel: '暂无粉丝数据',
      regionsLabel: '暂无地区'
    });
  });

  it('searches names and regions', () => {
    expect(
      deriveBloggerView(BLOGGERS, { search: 'JASON' })[0].id
    ).toBe('blogger-bilibili-403082144');
    // 地区关键词仍参与搜索（搜「沈阳」命中 regions 含沈阳的博主）
    expect(
      deriveBloggerView(BLOGGERS, { search: '沈阳' }).map((blogger) => blogger.id)
    ).toEqual(BLOGGERS.map((blogger) => blogger.id));
  });

  it('returns every blogger when the search is empty, ordered by latest update', () => {
    const result = deriveBloggerView(BLOGGERS, { search: '' });
    expect(result).toHaveLength(BLOGGERS.length);
    const timestamps = result.map((blogger) => blogger.updatedAt);
    expect([...timestamps].sort((left, right) => right - left)).toEqual(timestamps);
  });

  it('filters by keyword only — the city filter has been removed', () => {
    // 城市筛选已按产品决定移除；只保留关键词搜索
    const noMatch = deriveBloggerView(BLOGGERS, { search: '不存在的博主' });
    expect(noMatch).toHaveLength(0);
  });

  it('derives the blogger frequent spots from linked stores, latest first', () => {
    const blogger = BLOGGERS.find((item) => item.id === 'blogger-bilibili-1781681364')!;
    expect(deriveBloggerSpots(blogger, STORES)).toEqual(['沈阳市']);
  });

  it('derives at most five distinct spots in store update order', () => {
    const spots = deriveBloggerSpots(
      { ...BLOGGERS[0], storeIds: ['missing', 'store-shenyang-fulong-fast-food-zhongjie'] },
      STORES
    );
    // 回退到 1.0.49 行为：spots 用 minRegionLabel（保留「市」），并最多 5 个
    expect(spots).toEqual(['沈阳市']);
  });

  it('resolves related stores in the blogger-defined order', () => {
    const blogger = BLOGGERS.find((item) => item.id === 'blogger-bilibili-1781681364')!;
    expect(resolveBloggerStores(blogger, STORES).map((store) => store.id)).toEqual([
      'store-shenyang-fulong-fast-food-zhongjie'
    ]);
  });

  it('resolves the Shenyang store for the real Bilibili blogger', () => {
    const blogger = BLOGGERS.find((item) => item.id === 'blogger-bilibili-33878413')!;
    expect(resolveBloggerStores(blogger, STORES).map((store) => store.id)).toEqual([
      'store-shenyang-fulong-fast-food-zhongjie'
    ]);
  });

  it('derives the latest current-blogger video cover in blogger store order', () => {
    const blogger = BLOGGERS.find((item) => item.id === 'blogger-bilibili-1781681364')!;
    const videos: VisitVideo[] = [
      {
        id: 'video-old',
        platform: 'bilibili',
        bvid: 'BV1OldVideo1',
        sourceUrl: 'https://www.bilibili.com/video/BV1OldVideo1',
        coverPath: '/assets/videos/old.jpg',
        bloggerId: blogger.id,
        storeIds: ['store-shenyang-fulong-fast-food-zhongjie'],
        status: 'published',
        revision: 1,
        createdAt: 1,
        updatedAt: 10
      },
      {
        id: 'video-latest',
        platform: 'bilibili',
        bvid: 'BV1Latest001',
        sourceUrl: 'https://www.bilibili.com/video/BV1Latest001',
        coverPath: '/assets/videos/latest.jpg',
        bloggerId: blogger.id,
        storeIds: ['store-shenyang-fulong-fast-food-zhongjie'],
        status: 'published',
        revision: 1,
        createdAt: 2,
        updatedAt: 20
      },
      {
        id: 'video-other-blogger',
        platform: 'bilibili',
        bvid: 'BV1OtherBlog1',
        sourceUrl: 'https://www.bilibili.com/video/BV1OtherBlog1',
        coverPath: '/assets/videos/other.jpg',
        bloggerId: 'blogger-bilibili-403082144',
        storeIds: ['store-shenyang-fulong-fast-food-zhongjie'],
        status: 'published',
        revision: 1,
        createdAt: 3,
        updatedAt: 30
      },
      {
        id: 'video-draft',
        platform: 'bilibili',
        bvid: 'BV1DraftVide1',
        sourceUrl: 'https://www.bilibili.com/video/BV1DraftVide1',
        coverPath: '/assets/videos/draft.jpg',
        bloggerId: blogger.id,
        storeIds: ['store-shenyang-fulong-fast-food-zhongjie'],
        status: 'draft',
        revision: 1,
        createdAt: 4,
        updatedAt: 40
      }
    ];

    const cards = buildBloggerStoreCards(blogger, videos, STORES, ['store-shenyang-fulong-fast-food-zhongjie']);
    expect(cards.find((item) => item.id === 'store-shenyang-fulong-fast-food-zhongjie')).toMatchObject({
      coverPath: '/assets/videos/latest.jpg',
      favorite: true
    });
    expect(cards.map((item) => item.id)).toEqual(blogger.storeIds);
  });

  it('uses the default store cover when no current-blogger video matches', () => {
    const blogger = BLOGGERS.find((item) => item.id === 'blogger-bilibili-33878413')!;
    const cards = buildBloggerStoreCards(blogger, [], STORES, []);

    expect(cards).toHaveLength(1);
    expect(cards[0].coverPath).toBe('');
    expect(cards[0].store.imagePath).toBe(`${CLOUD_ASSET_PREFIX}/videos/video-bilibili-BV16YTxz3Evq.jpg`);
  });

  it('merges multiple stores of one video into a single card', () => {
    const blogger = BLOGGERS.find((item) => item.id === 'blogger-bilibili-403082144')!;
    const shenyangStore = STORES.find((item) => item.id === 'store-shenyang-fulong-fast-food-zhongjie')!;
    const extraStore = STORES.find((item) => item.id === 'store-xining-yak-bone-soup')!;
    const multiStoreBlogger: Blogger = {
      ...blogger,
      id: 'blogger-multi-store',
      storeIds: [shenyangStore.id, extraStore.id]
    };
    const videos: VisitVideo[] = [
      {
        id: 'video-multi',
        platform: 'bilibili',
        bvid: 'BV1MultiSt00',
        sourceUrl: 'https://www.bilibili.com/video/BV1MultiSt00',
        coverPath: '/assets/videos/multi.jpg',
        bloggerId: multiStoreBlogger.id,
        storeIds: [shenyangStore.id, extraStore.id],
        status: 'published',
        revision: 1,
        createdAt: 1,
        updatedAt: 2
      }
    ];

    const cards = buildBloggerStoreCards(multiStoreBlogger, videos, STORES, []);

    expect(cards).toHaveLength(1);
    expect(cards[0].id).toBe(shenyangStore.id);
    expect(cards[0].coverPath).toBe('/assets/videos/multi.jpg');
  });

  it('shows different covers for the shared store on different blogger details', () => {
    const sharedStoreId = 'store-shenyang-fulong-fast-food-zhongjie';
    const weiwei = BLOGGERS.find((item) => item.id === 'blogger-bilibili-1781681364')!;
    const jason = BLOGGERS.find((item) => item.id === 'blogger-bilibili-403082144')!;
    const videos: VisitVideo[] = [
      {
        id: 'video-weiwei',
        platform: 'bilibili',
        bvid: 'BV16YTxz3Evq',
        sourceUrl: 'https://www.bilibili.com/video/BV16YTxz3Evq',
        coverPath: '/assets/videos/weiwei.jpg',
        bloggerId: weiwei.id,
        storeIds: [sharedStoreId],
        status: 'published',
        revision: 1,
        createdAt: 1,
        updatedAt: 2
      },
      {
        id: 'video-jason',
        platform: 'bilibili',
        bvid: 'BV1eVkgYAEPi',
        sourceUrl: 'https://www.bilibili.com/video/BV1eVkgYAEPi',
        coverPath: '/assets/videos/jason.jpg',
        bloggerId: jason.id,
        storeIds: [sharedStoreId],
        status: 'published',
        revision: 1,
        createdAt: 1,
        updatedAt: 2
      }
    ];

    const weiweiCover = buildBloggerStoreCards(weiwei, videos, STORES, []).find(
      (item) => item.id === sharedStoreId
    )?.coverPath;
    const jasonCover = buildBloggerStoreCards(jason, videos, STORES, []).find(
      (item) => item.id === sharedStoreId
    )?.coverPath;

    expect(weiweiCover).toBe('/assets/videos/weiwei.jpg');
    expect(jasonCover).toBe('/assets/videos/jason.jpg');
    expect(weiweiCover).not.toBe(jasonCover);
  });

  it('uses publication time when choosing a current blogger cover', () => {
    const blogger = BLOGGERS.find((item) => item.id === 'blogger-bilibili-1781681364')!;
    const storeId = blogger.storeIds[0];
    const videos: VisitVideo[] = [
      {
        id: 'video-republished',
        platform: 'bilibili',
        bvid: 'BV1Republish1',
        sourceUrl: 'https://www.bilibili.com/video/BV1Republish1',
        coverPath: '/assets/videos/republished.jpg',
        bloggerId: blogger.id,
        storeIds: [storeId],
        status: 'published',
        revision: 1,
        createdAt: 1,
        updatedAt: 30,
        publishedAt: 10
      },
      {
        id: 'video-new-publish',
        platform: 'bilibili',
        bvid: 'BV1NewPublish',
        sourceUrl: 'https://www.bilibili.com/video/BV1NewPublish',
        coverPath: '/assets/videos/new-publish.jpg',
        bloggerId: blogger.id,
        storeIds: [storeId],
        status: 'published',
        revision: 1,
        createdAt: 2,
        updatedAt: 20,
        publishedAt: 20
      }
    ];

    expect(buildBloggerStoreCards(blogger, videos, STORES, [])[0].coverPath)
      .toBe('/assets/videos/new-publish.jpg');
  });

  it('formats complete video metadata and keeps legacy videos readable', () => {
    const complete: VisitVideo = {
      id: 'video-complete',
      platform: 'bilibili',
      bvid: 'BV16YTxz3Evq',
      sourceUrl: 'https://www.bilibili.com/video/BV16YTxz3Evq',
      coverPath: '/assets/videos/complete.jpg',
      title: '沈阳最大的自助大盒饭，16块随便吃，味道怎么样？——富龙快餐店',
      viewCount: 591624,
      publishedAt: 1_749_114_559_000,
      bloggerId: 'blogger-bilibili-1781681364',
      storeIds: ['store-shenyang-fulong-fast-food-zhongjie'],
      status: 'published',
      revision: 1,
      createdAt: 1,
      updatedAt: 2
    };
    const legacy: VisitVideo = {
      ...complete,
      id: 'video-legacy',
      bvid: 'BV1Legacy001',
      sourceUrl: 'https://www.bilibili.com/video/BV1Legacy001',
      title: undefined,
      viewCount: undefined,
      publishedAt: undefined
    };

    expect(buildBloggerVisitVideoCards([complete, legacy])).toEqual([
      {
        id: complete.id,
        bvid: complete.bvid,
        coverPath: complete.coverPath,
        titleLabel: complete.title,
        metadataLabel: '59.2万次播放 · 2025-06-05'
      },
      {
        id: legacy.id,
        bvid: legacy.bvid,
        coverPath: legacy.coverPath,
        titleLabel: legacy.bvid,
        metadataLabel: ''
      }
    ]);
  });
});

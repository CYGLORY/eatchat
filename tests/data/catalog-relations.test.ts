import { describe, expect, it } from 'vitest';
import { BLOGGERS } from '../../miniprogram/data/bloggers';
import { STORES } from '../../miniprogram/data/stores';
import { VISIT_VIDEOS } from '../../miniprogram/data/visit-videos';

const TEST_STORE_ID = 'store-xining-yak-bone-soup';
const CLOUD_ASSET_PREFIX = 'cloud://cloudbase-d8g56garxf565ee8a.636c-cloudbase-d8g56garxf565ee8a-1454002925/eat-what';
const SHENYANG_STORE_ID = 'store-shenyang-fulong-fast-food-zhongjie';

describe('shared catalog relations', () => {
  it('defines the xining yak bone soup test store with verified map fields', () => {
    const store = STORES.find((item) => item.id === TEST_STORE_ID);

    expect(store).toMatchObject({
      id: TEST_STORE_ID,
      name: '鲁老大牦牛大骨汤(怡宁小区店)',
      category: '牦牛大骨汤',
      averagePriceCents: 2800,
      cityName: '西宁市',
      address: '青海省西宁市城北区小桥大街街道西海路51号西格城市广场A-17号',
      latitude: 36.658064,
      longitude: 101.750831,
      imagePath: `${CLOUD_ASSET_PREFIX}/stores/store-xining-yak-bone-soup.jpg`,
      tags: ['牦牛大骨汤', '青海风味', '暖汤'],
      isLocalSpecialty: true
    });
  });

  it('keeps the test store free of virtual blogger links after cleanup', () => {
    const store = STORES.find((item) => item.id === TEST_STORE_ID);

    expect(store?.bloggerIds).toEqual([]);
    expect(BLOGGERS.every((blogger) => !blogger.storeIds.includes(TEST_STORE_ID))).toBe(true);
  });

  it('defines published catalog persistence fields for local seeds', () => {
    expect(STORES.every((store) =>
      store.status === 'published' &&
      store.coordinateSystem === 'gcj02' &&
      store.revision === 1 &&
      store.createdAt <= store.updatedAt
    )).toBe(true);
    expect(BLOGGERS.every((blogger) =>
      blogger.status === 'published' &&
      blogger.revision === 1 &&
      blogger.createdAt <= blogger.updatedAt
    )).toBe(true);
  });

  it('keeps local visit video relations and cover paths consistent', () => {
    const bloggerIds = new Set(BLOGGERS.map((blogger) => blogger.id));
    const storeIds = new Set(STORES.map((store) => store.id));

    expect(VISIT_VIDEOS.length).toBeGreaterThanOrEqual(2);
    expect(VISIT_VIDEOS.every((video) =>
      video.status === 'published' &&
      bloggerIds.has(video.bloggerId) &&
      video.storeIds.length > 0 &&
      video.storeIds.every((storeId) => storeIds.has(storeId)) &&
      BLOGGERS.find((blogger) => blogger.id === video.bloggerId)?.storeIds.includes(video.storeIds[0]) === true &&
      STORES.find((store) => store.id === video.storeIds[0])?.bloggerIds.includes(video.bloggerId) === true &&
      video.coverPath.startsWith(`${CLOUD_ASSET_PREFIX}/videos/`)
    )).toBe(true);
    expect(new Set(VISIT_VIDEOS.map((video) => video.coverPath)).size).toBe(VISIT_VIDEOS.length);
  });

  it('defines the spreadsheet blogger and store import relation', () => {
    const store = STORES.find((item) => item.id === SHENYANG_STORE_ID);
    const bloggers = BLOGGERS.filter((blogger) => blogger.storeIds.includes(SHENYANG_STORE_ID));
    const videos = VISIT_VIDEOS.filter((video) => video.storeIds.includes(SHENYANG_STORE_ID));

    expect(store).toMatchObject({
      name: '富龙快餐店(中街店)',
      cityName: '沈阳市',
      address: '辽宁省沈阳市大东区北顺城路212号',
      longitude: 123.45038,
      latitude: 41.80247
    });
    expect(bloggers.map((blogger) => ({
      name: blogger.name,
      uid: blogger.platformAccountId,
      followers: blogger.followerLabel,
      avatarPath: blogger.avatarPath
    }))).toEqual([
      {
        name: '特厨魏味-', uid: '1781681364', followers: '52.5w粉丝',
        avatarPath: `${CLOUD_ASSET_PREFIX}/bloggers/blogger-1781681364-avatar.jpg`
      },
      {
        name: 'JASON刘雨鑫', uid: '403082144', followers: '75.1w粉丝',
        avatarPath: `${CLOUD_ASSET_PREFIX}/bloggers/blogger-bilibili-403082144.jpg`
      },
      {
        name: '南北饭斗罗', uid: '598747718', followers: '39.2w粉丝',
        avatarPath: `${CLOUD_ASSET_PREFIX}/bloggers/blogger-bilibili-598747718.jpg`
      },
      {
        name: '睿哥有点小食力', uid: '33878413', followers: '42.0w粉丝',
        avatarPath: `${CLOUD_ASSET_PREFIX}/bloggers/blogger-bilibili-33878413.jpg`
      }
    ]);
    expect(videos.map((video) => ({
      bvid: video.bvid,
      title: video.title,
      viewCount: video.viewCount,
      publishedAt: video.publishedAt
    }))).toEqual([
      {
        bvid: 'BV16YTxz3Evq',
        title: '沈阳最大的自助大盒饭，16块随便吃，味道怎么样？——富龙快餐店',
        viewCount: 591624,
        publishedAt: 1_749_114_559_000
      },
      {
        bvid: 'BV1eVkgYAEPi',
        title: '辽宁沈阳，16/位自助盒饭，尝尝怎么样？',
        viewCount: 199916,
        publishedAt: 1_734_605_400_000
      },
      {
        bvid: 'BV17B6iBeEeG',
        title: '挑战东北爆火自助餐！17元60多种菜随便吃，荤素不限量！哥俩终于能过把瘾了~',
        viewCount: 456071,
        publishedAt: 1_769_782_200_000
      },
      {
        bvid: 'BV13LHCzmEme',
        title: '60道菜17元，盒饭赛酒家，东北平价自助天花板！【睿哥一顿(上)】',
        viewCount: 320588,
        publishedAt: 1_757_496_600_000
      }
    ]);
  });
});

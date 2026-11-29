import type { VisitVideo } from '../models/visit-video';

type LocalVisitVideoInput = Omit<VisitVideo, 'status' | 'revision' | 'createdAt'>;

function defineVisitVideo(value: LocalVisitVideoInput): VisitVideo {
  return {
    ...value,
    status: 'published',
    revision: 1,
    createdAt: value.updatedAt
  };
}

export const VISIT_VIDEOS: readonly VisitVideo[] = [
  defineVisitVideo({
    id: 'video-bilibili-BV16YTxz3Evq',
    platform: 'bilibili',
    bvid: 'BV16YTxz3Evq',
    sourceUrl: 'https://www.bilibili.com/video/BV16YTxz3Evq',
    coverPath: 'cloud://cloudbase-d8g56garxf565ee8a.636c-cloudbase-d8g56garxf565ee8a-1454002925/eat-what/videos/video-bilibili-BV16YTxz3Evq.jpg',
    title: '沈阳最大的自助大盒饭，16块随便吃，味道怎么样？——富龙快餐店',
    viewCount: 591624,
    publishedAt: 1_749_114_559_000,
    bloggerId: 'blogger-bilibili-1781681364',
    storeIds: ['store-shenyang-fulong-fast-food-zhongjie'],
    updatedAt: 1_786_283_592_000
  }),
  defineVisitVideo({
    id: 'video-bilibili-BV1eVkgYAEPi',
    platform: 'bilibili',
    bvid: 'BV1eVkgYAEPi',
    sourceUrl: 'https://www.bilibili.com/video/BV1eVkgYAEPi',
    coverPath: 'cloud://cloudbase-d8g56garxf565ee8a.636c-cloudbase-d8g56garxf565ee8a-1454002925/eat-what/videos/video-bilibili-BV1eVkgYAEPi.jpg',
    title: '辽宁沈阳，16/位自助盒饭，尝尝怎么样？',
    viewCount: 199916,
    publishedAt: 1_734_605_400_000,
    bloggerId: 'blogger-bilibili-403082144',
    storeIds: ['store-shenyang-fulong-fast-food-zhongjie'],
    updatedAt: 1_786_283_592_000
  }),
  defineVisitVideo({
    id: 'video-bilibili-BV17B6iBeEeG',
    platform: 'bilibili',
    bvid: 'BV17B6iBeEeG',
    sourceUrl: 'https://www.bilibili.com/video/BV17B6iBeEeG',
    coverPath: 'cloud://cloudbase-d8g56garxf565ee8a.636c-cloudbase-d8g56garxf565ee8a-1454002925/eat-what/videos/video-bilibili-BV17B6iBeEeG.jpg',
    title: '挑战东北爆火自助餐！17元60多种菜随便吃，荤素不限量！哥俩终于能过把瘾了~',
    viewCount: 456071,
    publishedAt: 1_769_782_200_000,
    bloggerId: 'blogger-bilibili-598747718',
    storeIds: ['store-shenyang-fulong-fast-food-zhongjie'],
    updatedAt: 1_786_283_592_000
  }),
  defineVisitVideo({
    id: 'video-bilibili-BV13LHCzmEme',
    platform: 'bilibili',
    bvid: 'BV13LHCzmEme',
    sourceUrl: 'https://www.bilibili.com/video/BV13LHCzmEme',
    coverPath: 'cloud://cloudbase-d8g56garxf565ee8a.636c-cloudbase-d8g56garxf565ee8a-1454002925/eat-what/videos/video-bilibili-BV13LHCzmEme.jpg',
    title: '60道菜17元，盒饭赛酒家，东北平价自助天花板！【睿哥一顿(上)】',
    viewCount: 320588,
    publishedAt: 1_757_496_600_000,
    bloggerId: 'blogger-bilibili-33878413',
    storeIds: ['store-shenyang-fulong-fast-food-zhongjie'],
    updatedAt: 1_786_283_592_000
  })
];

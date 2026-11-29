import type { Store } from '../models/store';

const CITY_CODES: Record<string, string> = {
  广州市: '440100',
  佛山市: '440600',
  深圳市: '440300',
  上海市: '310100',
  成都市: '510100',
  西宁市: '630100',
  沈阳市: '210100',
  昆明市: '530100'
};

type LocalStoreInput = Omit<Store,
  'cityCode' | 'coordinateSystem' | 'dataSource' |
  'status' | 'revision' | 'createdAt'>;

function defineStore(value: LocalStoreInput): Store {
  const cityCode = CITY_CODES[value.cityName];
  if (!cityCode) {
    throw new Error(`未配置城市编码：${value.cityName}`);
  }

  return {
    ...value,
    cityCode,
    coordinateSystem: 'gcj02',
    dataSource: 'local-seed',
    status: 'published',
    revision: 1,
    createdAt: value.updatedAt
  };
}

export const STORES: readonly Store[] = [
  defineStore({
    id: 'store-xining-yak-bone-soup',
    name: '鲁老大牦牛大骨汤(怡宁小区店)',
    category: '牦牛大骨汤',
    averagePriceCents: 2800,
    cityName: '西宁市',
    address: '青海省西宁市城北区小桥大街街道西海路51号西格城市广场A-17号',
    latitude: 36.658064,
    longitude: 101.750831,
    imagePath: 'cloud://cloudbase-d8g56garxf565ee8a.636c-cloudbase-d8g56garxf565ee8a-1454002925/eat-what/stores/store-xining-yak-bone-soup.jpg',
    bloggerIds: [],
    tags: ['牦牛大骨汤', '青海风味', '暖汤'],
    isLocalSpecialty: true,
    updatedAt: 1_720_000_800_000
  }),
  defineStore({
    id: 'store-shenyang-fulong-fast-food-zhongjie',
    name: '富龙快餐店(中街店)',
    category: '自助盒饭',
    averagePriceCents: null,
    cityName: '沈阳市',
    address: '辽宁省沈阳市大东区北顺城路212号',
    latitude: 41.80247,
    longitude: 123.45038,
    imagePath: 'cloud://cloudbase-d8g56garxf565ee8a.636c-cloudbase-d8g56garxf565ee8a-1454002925/eat-what/videos/video-bilibili-BV16YTxz3Evq.jpg',
    bloggerIds: [
      'blogger-bilibili-1781681364',
      'blogger-bilibili-403082144',
      'blogger-bilibili-598747718',
      'blogger-bilibili-33878413'
    ],
    tags: [],
    isLocalSpecialty: false,
    updatedAt: 1_786_283_592_000
  })
];

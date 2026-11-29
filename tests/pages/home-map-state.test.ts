import { describe, expect, it } from 'vitest';
import { FALLBACK_BLOGGER_AVATAR_PATH } from '../../miniprogram/components/store-map/types';
import type { Blogger } from '../../miniprogram/models/blogger';
import type { Store } from '../../miniprogram/models/store';
import { deriveMapStoreItems } from '../../miniprogram/pages/home/home-map-state';

function createStore(bloggerIds: string[]): Store {
  return {
    id: 'store-map-test',
    name: '地图测试门店',
    category: '粤菜',
    averagePriceCents: 3200,
    cityName: '广州市',
    cityCode: '440100',
    address: '越秀区测试路1号',
    latitude: 23.1293,
    longitude: 113.2647,
    imagePath: '/assets/stores/store-guangzhou-noodles.jpg',
    bloggerIds,
    tags: ['测试'],
    isLocalSpecialty: true,
    coordinateSystem: 'gcj02',
    dataSource: 'test-fixture',
    status: 'published',
    revision: 1,
    createdAt: 1_720_000_000_000,
    updatedAt: 1_720_000_000_000
  };
}

function createBlogger(id: string, name = id, avatarPath = `/assets/avatars/${id}.png`): Blogger {
  return {
    id,
    name,
    bio: '',
    avatarPath,
    followerLabel: '',
    regions: ['广州'],
    storeIds: ['store-map-test'],
    status: 'published',
    revision: 1,
    createdAt: 1_720_000_000_000,
    updatedAt: 1_720_000_000_000
  };
}

describe('home map state', () => {
  it('keeps blogger order, removes duplicates, caps avatars, and counts overflow', () => {
    const result = deriveMapStoreItems(
      [createStore(['blogger-4', 'blogger-2', 'blogger-4', 'missing', 'blogger-1', 'blogger-3'])],
      [
        createBlogger('blogger-1', '一号'),
        createBlogger('blogger-2', '二号'),
        createBlogger('blogger-3', '三号'),
        createBlogger('blogger-4', '四号')
      ]
    );

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: 'store-map-test',
      name: '地图测试门店',
      latitude: 23.1293,
      longitude: 113.2647,
      overflowCount: 1
    });
    expect(result[0].avatars.map((avatar) => avatar.id)).toEqual([
      'blogger-4',
      'blogger-2',
      'blogger-1'
    ]);
  });

  it('uses the fallback avatar when every blogger relation is invalid', () => {
    const [item] = deriveMapStoreItems([createStore(['missing'])], []);

    expect(item.avatars).toEqual([
      {
        id: 'fallback:store-map-test',
        name: '博主头像',
        avatarPath: FALLBACK_BLOGGER_AVATAR_PATH
      }
    ]);
    expect(item.overflowCount).toBe(0);
  });

  it('falls back only for an empty avatar path while preserving blogger identity', () => {
    const [item] = deriveMapStoreItems(
      [createStore(['blogger-1'])],
      [createBlogger('blogger-1', '一号', '')]
    );

    expect(item.avatars).toEqual([
      {
        id: 'blogger-1',
        name: '一号',
        avatarPath: FALLBACK_BLOGGER_AVATAR_PATH
      }
    ]);
  });
});

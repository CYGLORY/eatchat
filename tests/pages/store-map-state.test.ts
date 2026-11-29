import { describe, expect, it } from 'vitest';
import {
  createStoreMapState,
  resolveStoreId
} from '../../miniprogram/components/store-map/store-map-state';
import type { MapStoreItem } from '../../miniprogram/components/store-map/types';

const item: MapStoreItem = {
  id: 'store-1',
  name: '很长的地图门店名称',
  address: '越秀区测试路1号',
  imagePath: '/assets/stores/store-guangzhou-noodles.jpg',
  latitude: 23.1293,
  longitude: 113.2647,
  avatars: [
    { id: 'blogger-1', name: '一号', avatarPath: '/assets/avatars/blogger-lingnan.png' },
    { id: 'blogger-2', name: '二号', avatarPath: '/assets/avatars/blogger-city-table.png' }
  ],
  overflowCount: 2
};

describe('store map state', () => {
  it('builds an always-visible custom callout anchored to the store coordinate', () => {
    const state = createStoreMapState([item], 'store-1');

    expect(state.markers).toEqual([
      expect.objectContaining({
        id: 1,
        latitude: 23.1293,
        longitude: 113.2647,
        customCallout: { display: 'ALWAYS', anchorY: -8 }
      })
    ]);
    expect(state.callouts).toEqual([{ markerId: 1, ...item }]);
    expect(state.selectedStore).toEqual(item);
  });

  it('resolves marker ids and rejects unknown markers', () => {
    const state = createStoreMapState([item], '');

    expect(resolveStoreId(state.markerStoreIds, 1)).toBe('store-1');
    expect(resolveStoreId(state.markerStoreIds, 0)).toBeUndefined();
    expect(resolveStoreId(state.markerStoreIds, 2)).toBeUndefined();
  });
});

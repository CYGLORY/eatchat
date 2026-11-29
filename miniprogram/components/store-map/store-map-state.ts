import type { MapStoreItem } from './types';

interface NativeMapMarkerView {
  id: number;
  latitude: number;
  longitude: number;
  iconPath: string;
  width: number;
  height: number;
  anchor: { x: number; y: number };
  'aria-label': string;
  customCallout?: { display: 'ALWAYS'; anchorY: number };
}

export interface MapCalloutView extends MapStoreItem {
  markerId: number;
}

export interface MapClusterInput {
  id: string;
  latitude: number;
  longitude: number;
  count: number;
}

export interface StoreMapState {
  markers: NativeMapMarkerView[];
  callouts: MapCalloutView[];
  /** markerId → 门店 id；聚合点该值为空字符串（不可直接跳详情）。 */
  markerStoreIds: string[];
  selectedStore: MapStoreItem | null;
}

/**
 * 聚合点用一个**中性小圆点**表示：只靠尺寸和底色区分，不再显示数字或「N家」。
 * 数字标签会盖住地图内容、影响观感（用户明确要求去掉）。
 */
const CLUSTER_DOT_ICON = '/assets/icons/home-active.png';
const CLUSTER_DOT_SIZE = 12;
const STORE_MARKER_SIZE = 20;

export function createStoreMapState(
  items: readonly MapStoreItem[],
  selectedStoreId: string,
  clusters: readonly MapClusterInput[] = []
): StoreMapState {
  const storeMarkers: NativeMapMarkerView[] = items.map((item, index) => ({
    id: index + 1,
    latitude: item.latitude,
    longitude: item.longitude,
    iconPath: '/assets/icons/home-active.png',
    width: STORE_MARKER_SIZE,
    height: STORE_MARKER_SIZE,
    anchor: { x: 0.5, y: 0.5 },
    'aria-label': `${item.name}，${item.avatars.length + item.overflowCount}位博主推荐`,
    customCallout: { display: 'ALWAYS', anchorY: -8 }
  }));
  // 聚合点不带 customCallout：它没有数字标，也不需要浮层
  const clusterMarkers: NativeMapMarkerView[] = clusters.map((cluster, index) => ({
    id: items.length + index + 1,
    latitude: cluster.latitude,
    longitude: cluster.longitude,
    iconPath: CLUSTER_DOT_ICON,
    width: CLUSTER_DOT_SIZE,
    height: CLUSTER_DOT_SIZE,
    anchor: { x: 0.5, y: 0.5 },
    'aria-label': `${cluster.count}家门店在此附近`
  }));

  return {
    markers: [...storeMarkers, ...clusterMarkers],
    callouts: items.map((item, index) => ({ markerId: index + 1, ...item })),
    markerStoreIds: [
      ...items.map((item) => item.id),
      ...clusters.map(() => '')
    ],
    selectedStore: items.find((item) => item.id === selectedStoreId) ?? null
  };
}

export function resolveStoreId(
  markerStoreIds: readonly string[],
  markerId: number
): string | undefined {
  if (!Number.isInteger(markerId) || markerId < 1) return undefined;
  const storeId = markerStoreIds[markerId - 1];
  return storeId ? storeId : undefined;
}

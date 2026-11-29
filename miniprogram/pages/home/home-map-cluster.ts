import type { MapStoreItem } from '../../components/store-map/types';

/** 一个聚合点：代表网格内 count 家门店，位置取这些门店的质心。 */
export interface MapClusterItem {
  id: string;
  name: string;
  address: string;
  imagePath: string;
  latitude: number;
  longitude: number;
  /** 该聚合点覆盖的门店数（≥2）。 */
  count: number;
  /** 被聚合的门店 id，供后续（如点击展开、列表联动）使用。 */
  storeIds: string[];
}

/** 聚类结果：单店 marker 与聚合 marker 分开返回，模板可分别渲染。 */
export interface MapClusterResult {
  singles: MapStoreItem[];
  clusters: MapClusterItem[];
}

/** Web Mercator：经度转全局像素 X（zoom 为地图比例尺）。 */
function projectX(longitude: number, zoom: number): number {
  return ((longitude + 180) / 360) * 256 * 2 ** zoom;
}

/** Web Mercator：纬度转全局像素 Y。 */
function projectY(latitude: number, zoom: number): number {
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, latitude));
  const rad = (clamped * Math.PI) / 180;
  const mercator = Math.log(Math.tan(Math.PI / 4 + rad / 2));
  return (1 - mercator / Math.PI) / 2 * 256 * 2 ** zoom;
}

/**
 * 按比例尺把门店聚合成网格。
 *
 * 原理：把每个门店投影为当前比例尺下的**屏幕像素坐标**，再按 `gridPx` 像素的网格分桶；
 * 同一桶内多于 1 家即合成一个聚合点（位置取质心）。因此：
 * - 比例尺越小（缩小、看得越广）→ 同样的门店落在更少的像素里 → 聚合点更少；
 * - 比例尺越大（放大）→ 门店彼此分开 → 逐步还原为单店 marker。
 *
 * @param items 门店标记（全量）
 * @param scale 当前地图比例尺（微信 map 的 scale，3~20）
 * @param gridPx 聚合网格边长（像素）。约等于一个 marker 的占位尺寸。
 */
export function clusterMapItems(
  items: readonly MapStoreItem[],
  scale: number,
  gridPx = 64
): MapClusterResult {
  // 比例尺非法时不做聚合，直接全部单店展示（宁可多显示，也不要错误合并）
  if (!Number.isFinite(scale) || scale <= 0 || !Number.isFinite(gridPx) || gridPx <= 0) {
    return { singles: [...items], clusters: [] };
  }

  const buckets = new Map<string, MapStoreItem[]>();
  items.forEach((item) => {
    if (!Number.isFinite(item.latitude) || !Number.isFinite(item.longitude)) return;
    const cellX = Math.floor(projectX(item.longitude, scale) / gridPx);
    const cellY = Math.floor(projectY(item.latitude, scale) / gridPx);
    const key = `${cellX}:${cellY}`;
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.push(item);
    } else {
      buckets.set(key, [item]);
    }
  });

  const singles: MapStoreItem[] = [];
  const clusters: MapClusterItem[] = [];
  buckets.forEach((bucket) => {
    if (bucket.length === 1) {
      singles.push(bucket[0]);
      return;
    }
    const latitude = bucket.reduce((sum, item) => sum + item.latitude, 0) / bucket.length;
    const longitude = bucket.reduce((sum, item) => sum + item.longitude, 0) / bucket.length;
    clusters.push({
      id: `cluster:${bucket.map((item) => item.id).sort().join(',')}`,
      name: `${bucket.length}家门店`,
      address: bucket.map((item) => item.name).join('、'),
      imagePath: bucket[0].imagePath,
      latitude,
      longitude,
      count: bucket.length,
      storeIds: bucket.map((item) => item.id)
    });
  });

  return { singles, clusters };
}

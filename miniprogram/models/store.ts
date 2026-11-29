import type { CatalogStatus, CoordinateSystem } from './catalog';

export interface Coordinate {
  latitude: number;
  longitude: number;
}

export interface Store extends Coordinate {
  id: string;
  name: string;
  category: string;
  averagePriceCents: number | null;
  cityName: string;
  cityCode?: string;
  address: string;
  imagePath: string;
  bloggerIds: string[];
  /**
   * 平台编辑标签（人工在后台填写，默认空）。
   * 展示时排在 poiTags 之后，为空则不显示。
   */
  tags: string[];
  /**
   * 百度 POI 分类标签（自动补全写入，后台只读）。
   * 形如 ['美食', '中餐馆', '江浙菜', '浙菜']；旧门店可能没有该字段。
   */
  poiTags?: string[];
  isLocalSpecialty: boolean;
  businessHours?: string;
  coordinateSystem: CoordinateSystem;
  dataSource: string;
  status: CatalogStatus;
  revision: number;
  createdAt: number;
  updatedAt: number;
}

export interface StoreQuery {
  search?: string;
  cityName?: string;
  localOnly?: boolean;
  sort?: 'latest' | 'distance';
  origin?: Coordinate;
  /**
   * 请求全量匹配门店而不分页（服务端单次上限为 20 条）。
   *
   * 主页地图需要全部门店才能按比例尺做分级聚类，因此置为 `true`；
   * 列表视图拿到全量后在客户端分页渲染（见 `pages/home/index.ts`）。
   */
  all?: boolean;
  /**
   * 请求全量已发布探店视频。
   *
   * 「最新」视图的卡片由「门店 × 视频」展开，只取首屏门店的视频会让列表
   * 翻页翻不出新内容，因此列表翻页时置为 `true`，由客户端分页渲染。
   */
  allVideos?: boolean;
}

import type { CatalogStatus } from './catalog';

/** saveStore 载荷（对齐 openapi.yaml StoreDraft） */
export interface StoreDraft {
  id?: string;
  name: string;
  category: string;
  averagePriceCents: number | null;
  cityName: string;
  cityCode?: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
  dataSource: string;
  imagePath: string;
  bloggerIds: string[];
  /** 平台编辑标签（人工填写，默认空） */
  tags: string[];
  /** POI 分类标签（一般来自百度地图自动补全，也可在后台手工增删；旧数据可能没有） */
  poiTags?: string[];
  isLocalSpecialty: boolean;
  businessHours?: string;
}

/** 门店实体（对齐 miniprogram/models/store.ts + openapi Store） */
export interface Store extends StoreDraft {
  id: string;
  coordinateSystem: 'gcj02';
  status: CatalogStatus;
  revision: number;
  createdAt: number;
  updatedAt: number;
}

/** 列表页摘要（对齐 openapi AdminCatalogSummary） */
export interface StoreSummary {
  id: string;
  name: string;
  status: CatalogStatus;
  revision: number;
  updatedAt: number;
}

/** 列表响应（对齐 openapi AdminStorePage） */
export interface StorePage {
  items: StoreSummary[];
  page: number;
  pageSize: number;
  hasMore: boolean;
}

/** 地理编码候选（对齐 openapi GeocodeCandidate） */
export interface GeocodeCandidate {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
}

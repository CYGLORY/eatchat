import type { CatalogStatus } from './catalog';

/** saveVisitVideo 载荷（对齐 openapi.yaml VisitVideoDraft；bvid 为唯一键） */
export interface VisitVideoDraft {
  bvid: string;
  coverPath: string;
  title?: string;
  viewCount?: number;
  publishedAt?: number;
  bloggerId: string;
  storeIds: string[];
}

/** 探店视频实体（对齐 miniprogram/models/visit-video.ts + openapi VisitVideo） */
export interface VisitVideo extends VisitVideoDraft {
  id: string;
  platform: 'bilibili';
  sourceUrl: string;
  status: CatalogStatus;
  revision: number;
  createdAt: number;
  updatedAt: number;
}

/** 列表页摘要（对齐 openapi AdminVisitVideoSummary） */
export interface VisitVideoSummary {
  id: string;
  bvid: string;
  status: CatalogStatus;
  revision: number;
  updatedAt: number;
}

/** 列表响应（对齐 openapi AdminVisitVideoPage） */
export interface VisitVideoPage {
  items: VisitVideoSummary[];
  page: number;
  pageSize: number;
  hasMore: boolean;
}
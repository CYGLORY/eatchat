import type { CatalogStatus } from './catalog';

/** saveBlogger 载荷（对齐 openapi.yaml BloggerDraft） */
export interface BloggerDraft {
  id?: string;
  name: string;
  bio: string;
  avatarPath: string;
  platform: 'bilibili';
  platformAccountId: string;
  platformUrl: string;
  followerCount: number;
  followerCountUpdatedAt: number;
  regions: string[];
  storeIds: string[];
  dataSource?: string;
}

/** 博主实体（对齐 miniprogram/models/blogger.ts + openapi Blogger） */
export interface Blogger extends BloggerDraft {
  id: string;
  followerLabel: string;
  status: CatalogStatus;
  revision: number;
  createdAt: number;
  updatedAt: number;
}

/** 列表页摘要（对齐 openapi AdminCatalogSummary） */
export interface BloggerSummary {
  id: string;
  name: string;
  status: CatalogStatus;
  revision: number;
  updatedAt: number;
}

/** 列表响应（对齐 openapi AdminBloggerPage） */
export interface BloggerPage {
  items: BloggerSummary[];
  page: number;
  pageSize: number;
  hasMore: boolean;
}

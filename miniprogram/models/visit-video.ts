import type { CatalogStatus } from './catalog';

export interface VisitVideo {
  id: string;
  platform: 'bilibili';
  bvid: string;
  sourceUrl: string;
  coverPath: string;
  title?: string;
  viewCount?: number;
  publishedAt?: number;
  bloggerId: string;
  storeIds: string[];
  status: CatalogStatus;
  revision: number;
  createdAt: number;
  updatedAt: number;
}

export interface VisitVideoQuery {
  bloggerId: string;
  storeId?: string;
  page?: number;
  pageSize?: number;
}

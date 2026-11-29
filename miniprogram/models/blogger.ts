import type { CatalogStatus } from './catalog';

export interface Blogger {
  id: string;
  name: string;
  bio: string;
  avatarPath: string;
  followerLabel: string;
  platform?: 'bilibili';
  platformAccountId?: string;
  platformUrl?: string;
  followerCount?: number;
  followerCountUpdatedAt?: number;
  regions: string[];
  storeIds: string[];
  status: CatalogStatus;
  revision: number;
  createdAt: number;
  updatedAt: number;
}

export interface BloggerQuery {
  search?: string;
  region?: string[];
  sort?: 'updated' | 'region';
}

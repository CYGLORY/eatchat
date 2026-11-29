export type { Blogger, BloggerQuery } from '../../miniprogram/models/blogger';
export type { Store, StoreQuery, Coordinate } from '../../miniprogram/models/store';
export type { VisitVideo, VisitVideoQuery } from '../../miniprogram/models/visit-video';
export type { EnvironmentKind } from './database-schema';
export interface CloudFunctionContext {
  openId?: string;
  uid?: string;
  customUserId?: string;
  requestId: string;
}
export interface PageResult<T> { items: T[]; page: number; pageSize: number; hasMore: boolean; }

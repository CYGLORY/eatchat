import type { FavoriteEntry } from '../../../miniprogram/models/favorite';
import type { Blogger, Store, VisitVideo } from '../../shared/types';

export interface StoreCandidateQuery {
  cityName: string;
  localOnly: boolean | undefined;
  search: string;
}

export interface BloggerCandidateQuery {
  regions: string[];
  search: string;
}

export interface CatalogDataSource {
  listStoreCandidates(query: StoreCandidateQuery): Promise<Store[]>;
  getPublishedStore(id: string): Promise<Store | null>;
  listBloggerCandidates(query: BloggerCandidateQuery): Promise<Blogger[]>;
  getPublishedBlogger(id: string): Promise<Blogger | null>;
  listPublishedVisitVideos(bloggerId: string): Promise<VisitVideo[]>;
  listAllPublishedVisitVideos(): Promise<VisitVideo[]>;
  listBloggersByIds(ids: string[]): Promise<Blogger[]>;
  listStoresByIds(ids: string[]): Promise<Store[]>;
  listPublishedVisitVideosByStoreIds(storeIds: string[]): Promise<VisitVideo[]>;
  listFavoriteEntries(ownerId: string): Promise<FavoriteEntry[]>;
}

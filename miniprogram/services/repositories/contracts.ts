import type { Blogger, BloggerQuery } from '../../models/blogger';
import type { FavoriteEntry, FavoriteStatus } from '../../models/favorite';
import type { StoreFeedback, StoreFeedbackDraft } from '../../models/feedback';
import type { VisitorProfile } from '../../models/profile';
import type { Store, StoreQuery } from '../../models/store';
import type { VisitVideo, VisitVideoQuery } from '../../models/visit-video';

export interface CatalogRepository {
  listStores(query?: StoreQuery): Promise<Store[]>;
  getStore(id: string): Promise<Store>;
  listBloggers(query?: BloggerQuery): Promise<Blogger[]>;
  getBlogger(id: string): Promise<Blogger>;
  listVisitVideos(query: VisitVideoQuery): Promise<VisitVideo[]>;
  getHomeFeed(query?: StoreQuery): Promise<HomeFeed>;
  getStoreDetail(id: string): Promise<StoreDetailFeed>;
  getBloggerDetail(id: string): Promise<BloggerDetailFeed>;
}

/** 首页聚合视图：一次云函数调用返回门店、博主、视频与当前用户收藏。 */
export interface HomeFeed {
  stores: Store[];
  bloggers: Blogger[];
  videos: VisitVideo[];
  favoriteStoreIds: string[];
  /** 收藏状态明细（想去/已去），供「想去」视图筛选与切换。 */
  favoriteStatuses: FavoriteEntry[];
}

/** 门店详情聚合视图：门店、关联博主、该门店视频、视频关联门店与当前用户收藏。 */
export interface StoreDetailFeed {
  store: Store;
  bloggers: Blogger[];
  videos: VisitVideo[];
  favoriteStoreIds: string[];
  /** 视频关联的多门店（含当前店），由云函数一并返回，避免前端再拉全量目录。 */
  stores: Store[];
}

/** 博主详情聚合视图：博主、关联门店、该博主视频与当前用户收藏。 */
export interface BloggerDetailFeed {
  blogger: Blogger;
  stores: Store[];
  videos: VisitVideo[];
  favoriteStoreIds: string[];
}

export interface FavoritesRepository {
  listFavoriteStoreIds(): Promise<string[]>;
  listFavorites(): Promise<FavoriteEntry[]>;
  setFavorite(storeId: string, favorite: boolean): Promise<void>;
  /** 将已收藏（或新收藏）门店标记为想去 / 已去。 */
  setFavoriteStatus(storeId: string, status: FavoriteStatus): Promise<void>;
}

export interface FollowsRepository {
  /** 当前用户已关注的博主 ID（按关注时间倒序）。 */
  listFollowingBloggerIds(): Promise<string[]>;
  /** 关注 / 取关（幂等）。 */
  setFollowing(bloggerId: string, following: boolean): Promise<void>;
}

export interface ProfileRepository {
  getVisitorProfile(): Promise<VisitorProfile>;
  initializeProfile(): Promise<VisitorProfile>;
  updateProfile(profile: { nickname?: string; avatarPath?: string }): Promise<VisitorProfile>;
  /** 聚合读取：一次返回资料与收藏门店 ID，减少一次云函数往返。 */
  getProfileFeed(): Promise<{ profile: VisitorProfile; favoriteStoreIds: string[] }>;
}

export interface FeedbackRepository {
  /** 提交门店反馈，成功返回反馈 ID 与初始状态。 */
  submitFeedback(draft: StoreFeedbackDraft): Promise<{ id: string; status: StoreFeedback['status'] }>;
  /** 查询当前用户提交过的反馈（用于查看处理进度）。 */
  listMyFeedback(): Promise<StoreFeedback[]>;
  /** 轻量计数：总数与晚于 since 的已处理数量（用于未读红点，避免拉全量列表）。 */
  countMyFeedback(since: number): Promise<{ total: number; unread: number }>;
}

export interface RepositoryBundle {
  catalog: CatalogRepository;
  favorites: FavoritesRepository;
  follows: FollowsRepository;
  profile: ProfileRepository;
  feedback: FeedbackRepository;
}

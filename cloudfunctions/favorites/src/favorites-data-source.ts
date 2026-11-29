import type { FavoriteEntry, FavoriteStatus } from '../../../miniprogram/models/favorite';

export interface FavoritesDataSource {
  listByOwnerId(ownerId: string): Promise<FavoriteEntry[]>;
  listLegacyByOpenId(openId: string): Promise<FavoriteEntry[]>;
  getPublishedStore(storeId: string): Promise<boolean>;
  set(ownerId: string, storeId: string, favorite: boolean, status: FavoriteStatus): Promise<void>;
  /** 更新已收藏门店的状态（想去/已去）；不存在时不创建。 */
  setStatus(ownerId: string, storeId: string, status: FavoriteStatus): Promise<void>;
  deleteLegacyByOpenId(openId: string, storeId: string): Promise<void>;
}

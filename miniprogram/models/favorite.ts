/** 收藏状态：想去 / 已去 */
export type FavoriteStatus = 'want' | 'visited';

export interface FavoriteItem {
  storeId: string;
  status: FavoriteStatus;
  createdAt: number;
}

/** 本地存储记录。v2 起 items 携带 status；v1 视为全部「想去」（读取时迁移）。 */
export interface FavoriteRecord {
  version: 2;
  items: FavoriteItem[];
}

/** 对外返回的收藏条目（不含时间等内部字段）。 */
export interface FavoriteEntry {
  storeId: string;
  status: FavoriteStatus;
}

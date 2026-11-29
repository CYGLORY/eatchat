import type { Blogger } from '../../models/blogger';
import type { Store } from '../../models/store';
import type { VisitVideo } from '../../models/visit-video';
import { formatPrice, minRegionLabel } from '../../utils/format';

export interface BloggerViewQuery {
  search: string;
}

export interface BloggerDisplay {
  bioLabel: string;
  followerLabel: string;
  regionsLabel: string;
}

export interface BloggerStoreCard {
  id: string;
  store: Store;
  priceLabel: string;
  favorite: boolean;
  coverPath: string;
}

export interface BloggerVisitVideoCard {
  id: string;
  bvid: string;
  coverPath: string;
  titleLabel: string;
  metadataLabel: string;
}

function normalize(value: string): string {
  return value.trim().toLocaleLowerCase('zh-CN');
}

function videoTimestamp(video: VisitVideo): number {
  return video.publishedAt ?? video.updatedAt;
}

export function getBloggerDisplay(blogger: Blogger): BloggerDisplay {
  return {
    bioLabel: blogger.bio || '资料待完善',
    followerLabel: blogger.followerLabel || '暂无粉丝数据',
    regionsLabel: blogger.regions.length ? blogger.regions.map(minRegionLabel).join(' · ') : '暂无地区'
  };
}

// 博主常去位置：按博主关联门店的城市去重，取更新时间最新的前 5 个
const MAX_SPOT_COUNT = 5;

export function deriveBloggerSpots(
  blogger: Blogger,
  stores: readonly Store[]
): string[] {
  const storesById = new Map(stores.map((store) => [store.id, store]));
  return blogger.storeIds
    .map((storeId) => storesById.get(storeId))
    .filter((store): store is Store => store !== undefined && store.status === 'published')
    .sort((left, right) => right.updatedAt - left.updatedAt)
    .map((store) => minRegionLabel(store.cityName))
    .filter((city, index, cities) => cities.indexOf(city) === index)
    .slice(0, MAX_SPOT_COUNT);
}

/**
 * 博主列表筛选与排序。
 *
 * 按城市筛选已按产品决定移除（城市数据来自稀疏字段，筛选结果不可靠），
 * 现在只保留关键词搜索，并按更新时间倒序展示。
 */
export function deriveBloggerView(
  bloggers: readonly Blogger[],
  query: BloggerViewQuery
): Blogger[] {
  const search = normalize(query.search);
  const filtered = bloggers.filter((blogger) => {
    if (!search) return true;
    return normalize([blogger.name, blogger.bio, ...blogger.regions].join(' ')).includes(search);
  });

  return [...filtered].sort((left, right) => right.updatedAt - left.updatedAt);
}

export function resolveBloggerStores(
  blogger: Blogger,
  stores: readonly Store[]
): Store[] {
  const storesById = new Map(stores.map((store) => [store.id, store]));
  return blogger.storeIds.flatMap((id) => {
    const store = storesById.get(id);
    return store ? [store] : [];
  });
}

export function buildBloggerStoreCards(
  blogger: Blogger,
  videos: readonly VisitVideo[],
  stores: readonly Store[],
  favoriteIds: readonly string[]
): BloggerStoreCard[] {
  const storesById = new Map(stores.map((store) => [store.id, store]));
  const videosByStoreId = new Map<string, VisitVideo>();

  for (const video of videos) {
    if (video.bloggerId !== blogger.id || video.status !== 'published') {
      continue;
    }
    for (const storeId of video.storeIds) {
      const current = videosByStoreId.get(storeId);
      if (!current || videoTimestamp(video) > videoTimestamp(current)
        || (videoTimestamp(video) === videoTimestamp(current) && video.updatedAt > current.updatedAt)) {
        videosByStoreId.set(storeId, video);
      }
    }
  }

  const favoriteSet = new Set(favoriteIds);
  const mergedStoreIds = new Set<string>();
  const cards: BloggerStoreCard[] = [];

  for (const storeId of blogger.storeIds) {
    if (mergedStoreIds.has(storeId)) continue;
    const store = storesById.get(storeId);
    if (!store) continue;
    const video = videosByStoreId.get(storeId);
    // 一视频多店：同一视频还探访了博主的其他门店 → 只渲染一张代表卡，其余门店并入
    if (video) {
      const linkedStoreIds = video.storeIds.filter(
        (id) => id !== storeId && blogger.storeIds.includes(id) && storesById.has(id)
      );
      for (const otherId of linkedStoreIds) mergedStoreIds.add(otherId);
    }
    cards.push({
      id: store.id,
      store,
      priceLabel: formatPrice(store.averagePriceCents),
      favorite: favoriteSet.has(store.id),
      coverPath: video?.coverPath ?? ''
    });
  }
  cards.sort((a, b) => {
    const aVideo = videosByStoreId.get(a.id);
    const bVideo = videosByStoreId.get(b.id);
    const aTime = aVideo ? videoTimestamp(aVideo) : a.store.updatedAt;
    const bTime = bVideo ? videoTimestamp(bVideo) : b.store.updatedAt;
    return bTime - aTime;
  });
  return cards;
}

function formatVideoViewCount(viewCount: number): string {
  if (viewCount < 10_000) return `${viewCount}次播放`;
  const tenThousands = (viewCount / 10_000).toFixed(1).replace(/\.0$/, '');
  return `${tenThousands}万次播放`;
}

function formatBeijingDate(timestamp: number): string {
  const date = new Date(timestamp + 8 * 60 * 60 * 1000);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function buildBloggerVisitVideoCards(
  videos: readonly VisitVideo[]
): BloggerVisitVideoCard[] {
  return videos.map((video) => {
    if (video.title === undefined
      || video.viewCount === undefined
      || video.publishedAt === undefined) {
      return {
        id: video.id,
        bvid: video.bvid,
        coverPath: video.coverPath,
        titleLabel: video.bvid,
        metadataLabel: ''
      };
    }
    return {
      id: video.id,
      bvid: video.bvid,
      coverPath: video.coverPath,
      titleLabel: video.title,
      metadataLabel: `${formatVideoViewCount(video.viewCount)} · ${formatBeijingDate(video.publishedAt)}`
    };
  });
}

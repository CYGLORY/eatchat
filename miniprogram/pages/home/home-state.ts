import type { Coordinate, Store } from '../../models/store';
import type { Blogger } from '../../models/blogger';
import type { FavoriteEntry, FavoriteStatus } from '../../models/favorite';
import type { VisitVideo } from '../../models/visit-video';
import type { HomeView } from '../../services/app-events';
import { distanceMeters } from '../../services/distance';
import { formatDistance, formatPrice } from '../../utils/format';

export interface HomeStoreCardItem {
  id: string;
  store: Store;
  priceLabel: string;
  bloggerName: string;
  bloggerId?: string;
  /** 博主头像，供卡片上的博主信息区展示；按 bloggerId 从博主列表取 */
  bloggerAvatarPath: string;
  coverPath: string;
  favorite: boolean;
  status: FavoriteStatus | '';
  distanceLabel: string;
}

export function deriveHomeStores(
  stores: readonly Store[],
  view: HomeView,
  favorites: readonly FavoriteEntry[],
  statusFilter: FavoriteStatus = 'want'
): Store[] {
  if (view === 'local') {
    return stores.filter((store) => store.isLocalSpecialty);
  }
  if (view === 'favorites') {
    const byId = new Map(stores.map((store) => [store.id, store]));
    return favorites
      .filter((entry) => entry.status === statusFilter)
      .flatMap((entry) => {
        const store = byId.get(entry.storeId);
        return store ? [store] : [];
      });
  }
  return [...stores];
}

function videoTimestamp(video: VisitVideo): number {
  return video.publishedAt ?? video.updatedAt;
}

/** 某门店 + 某博主的最新已发布视频（一视频多店合并时判断"该店是否展示该视频"）。 */
function latestVideoForStoreBlogger(
  store: Store,
  bloggerId: string,
  videos: readonly VisitVideo[]
): VisitVideo | undefined {
  let latest: VisitVideo | undefined;
  videos.forEach((video) => {
    if (video.status !== 'published'
      || video.bloggerId !== bloggerId
      || !video.storeIds.includes(store.id)) {
      return;
    }
    if (!latest || videoTimestamp(video) > videoTimestamp(latest)
      || (videoTimestamp(video) === videoTimestamp(latest) && video.updatedAt > latest.updatedAt)) {
      latest = video;
    }
  });
  return latest;
}

/** 仅「门店·最新」按视频展开为多卡；特色 / 想去 等视图保持一店一卡。 */
function isLatestStoresView(view: HomeView, sort: 'latest' | 'distance'): boolean {
  return view === 'stores' && sort === 'latest';
}

export function deriveHomeStoreCards(
  stores: readonly Store[],
  view: HomeView,
  favorites: readonly FavoriteEntry[],
  bloggers: readonly Blogger[],
  videos: readonly VisitVideo[],
  sort: 'latest' | 'distance',
  origin?: Coordinate
): HomeStoreCardItem[] {
  const favoriteSet = new Set(favorites.map((entry) => entry.storeId));
  const statusByStore = new Map(favorites.map((entry) => [entry.storeId, entry.status]));
  const bloggerNames = new Map(bloggers.map((blogger) => [blogger.id, blogger.name]));
  const bloggerAvatars = new Map(bloggers.map((blogger) => [blogger.id, blogger.avatarPath]));
  /** 一店一卡（非「门店·最新」展开）时的博主：取门店关联的第一个博主，供卡片展示与跳转。 */
  const primaryBlogger = (store: Store): { bloggerId: string; bloggerName: string; bloggerAvatarPath: string } => {
    const bloggerId = store.bloggerIds[0];
    if (!bloggerId) return { bloggerId: '', bloggerName: '', bloggerAvatarPath: '' };
    return {
      bloggerId,
      bloggerName: bloggerNames.get(bloggerId) ?? '',
      bloggerAvatarPath: bloggerAvatars.get(bloggerId) ?? ''
    };
  };
  const expandByVideo = isLatestStoresView(view, sort);
  const distanceLabel = (store: Store): string =>
    sort === 'distance' && origin ? formatDistance(distanceMeters(origin, store)) : '';
  const cards: Array<HomeStoreCardItem & { timestamp: number; storeOrder: number }> = [];

  stores.forEach((store, storeOrder) => {
    const base = {
      store,
      priceLabel: formatPrice(store.averagePriceCents),
      favorite: favoriteSet.has(store.id),
      status: statusByStore.get(store.id) ?? ('' as const),
      distanceLabel: distanceLabel(store)
    };
    if (!expandByVideo) {
      cards.push({
        ...base,
        ...primaryBlogger(store),
        id: store.id,
        coverPath: '',
        timestamp: store.updatedAt,
        storeOrder
      });
      return;
    }

    const latestByBlogger = new Map<string, VisitVideo>();
    store.bloggerIds.forEach((bloggerId) => {
      const latest = latestVideoForStoreBlogger(store, bloggerId, videos);
      if (latest) latestByBlogger.set(bloggerId, latest);
    });

    if (latestByBlogger.size === 0) {
      cards.push({
        ...base,
        ...primaryBlogger(store),
        id: store.id,
        coverPath: '',
        timestamp: store.updatedAt,
        storeOrder
      });
      return;
    }

    latestByBlogger.forEach((video) => {
      // 一视频多店：若更靠前的门店也以该视频为最新，则本店跳过（避免重复卡片）
      let skip = false;
      for (let earlierIndex = 0; earlierIndex < storeOrder; earlierIndex += 1) {
        const earlierStore = stores[earlierIndex];
        if (!video.storeIds.includes(earlierStore.id)) continue;
        if (!earlierStore.bloggerIds.includes(video.bloggerId)) continue;
        const earlierLatest = latestVideoForStoreBlogger(earlierStore, video.bloggerId, videos);
        if (earlierLatest?.id === video.id) {
          skip = true;
          break;
        }
      }
      if (skip) return;
      cards.push({
        ...base,
        id: `${store.id}:${video.bloggerId}`,
        bloggerName: bloggerNames.get(video.bloggerId) ?? '',
        bloggerId: video.bloggerId,
        bloggerAvatarPath: bloggerAvatars.get(video.bloggerId) ?? '',
        coverPath: video.coverPath,
        timestamp: videoTimestamp(video),
        storeOrder
      });
    });
  });

  if (sort === 'latest') {
    cards.sort((left, right) => right.timestamp - left.timestamp || left.storeOrder - right.storeOrder);
  }
  return cards.map(({ timestamp: _timestamp, storeOrder: _storeOrder, ...card }) => card);
}

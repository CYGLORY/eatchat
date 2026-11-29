import { BLOGGERS } from '../../../data/bloggers';
import { STORES } from '../../../data/stores';
import { VISIT_VIDEOS } from '../../../data/visit-videos';
import { FAVORITES_STORAGE_KEY } from '../../../config/constants';
import type { Blogger, BloggerQuery } from '../../../models/blogger';
import type { FavoriteEntry } from '../../../models/favorite';
import type { Store, StoreQuery } from '../../../models/store';
import type { VisitVideo, VisitVideoQuery } from '../../../models/visit-video';
import { distanceMeters } from '../../distance';
import type { StorageAdapter } from '../../storage-service';
import type {
  BloggerDetailFeed,
  CatalogRepository,
  HomeFeed,
  StoreDetailFeed
} from '../contracts';
import { RepositoryError } from '../errors';

function normalize(value: string | undefined): string {
  return value?.trim().toLocaleLowerCase('zh-CN') ?? '';
}

function cloneStore(store: Store): Store {
  return { ...store, bloggerIds: [...store.bloggerIds], tags: [...store.tags] };
}

function cloneBlogger(blogger: Blogger): Blogger {
  return { ...blogger, regions: [...blogger.regions], storeIds: [...blogger.storeIds] };
}

function cloneVisitVideo(video: VisitVideo): VisitVideo {
  return { ...video, storeIds: [...video.storeIds] };
}

export class LocalCatalogRepository implements CatalogRepository {
  constructor(private readonly storage?: StorageAdapter) {}

  private favoriteStoreIds(): string[] {
    return this.favoriteEntries().map((entry) => entry.storeId);
  }

  private favoriteEntries(): FavoriteEntry[] {
    const value = this.storage?.get<unknown>(FAVORITES_STORAGE_KEY);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
    const items = Reflect.get(value, 'items');
    if (!Array.isArray(items)) return [];
    return items.reduce<FavoriteEntry[]>((entries, item) => {
      if (item && typeof item === 'object' && typeof Reflect.get(item, 'storeId') === 'string') {
        const storeId = Reflect.get(item, 'storeId') as string;
        if (storeId && !entries.some((entry) => entry.storeId === storeId)) {
          entries.push({
            storeId,
            status: Reflect.get(item, 'status') === 'visited' ? 'visited' : 'want'
          });
        }
      }
      return entries;
    }, []);
  }

  async listStores(query: StoreQuery = {}): Promise<Store[]> {
    const search = normalize(query.search);
    let stores = STORES.filter((store) => {
      const text = normalize(
        [store.name, store.category, store.cityName, store.address, ...store.tags].join(' ')
      );
      return (
        (!search || text.includes(search)) &&
        (!query.cityName || store.cityName === query.cityName) &&
        (!query.localOnly || store.isLocalSpecialty)
      );
    });

    if (query.sort === 'distance' && query.origin) {
      stores = [...stores].sort((left, right) => {
        const delta = distanceMeters(query.origin!, left) - distanceMeters(query.origin!, right);
        return delta || right.updatedAt - left.updatedAt;
      });
    } else {
      stores = [...stores].sort((left, right) => right.updatedAt - left.updatedAt);
    }

    return stores.map(cloneStore);
  }

  async getStore(id: string): Promise<Store> {
    const store = STORES.find((item) => item.id === id);
    if (!store) {
      throw new RepositoryError('NOT_FOUND', '没有找到对应内容');
    }
    return cloneStore(store);
  }

  async listBloggers(query: BloggerQuery = {}): Promise<Blogger[]> {
    const search = normalize(query.search);
    const regions = query.region ?? [];
    let bloggers = BLOGGERS.filter((blogger) => {
      const text = normalize([blogger.name, blogger.bio, ...blogger.regions].join(' '));
      const regionMatch = regions.length === 0
        || regions.some((item) => blogger.regions.includes(item));
      return (
        (!search || text.includes(search)) &&
        regionMatch
      );
    });

    bloggers = [...bloggers].sort((left, right) => {
      if (query.sort === 'region' && regions.length > 0) {
        const leftMatch = regions.some((item) => left.regions.includes(item)) ? 1 : 0;
        const rightMatch = regions.some((item) => right.regions.includes(item)) ? 1 : 0;
        return rightMatch - leftMatch || right.updatedAt - left.updatedAt;
      }
      return right.updatedAt - left.updatedAt;
    });

    return bloggers.map(cloneBlogger);
  }

  async getBlogger(id: string): Promise<Blogger> {
    const blogger = BLOGGERS.find((item) => item.id === id);
    if (!blogger) {
      throw new RepositoryError('NOT_FOUND', '没有找到对应内容');
    }
    return cloneBlogger(blogger);
  }

  async listVisitVideos(query: VisitVideoQuery): Promise<VisitVideo[]> {
    return [...VISIT_VIDEOS]
      .filter((video) =>
        video.bloggerId === query.bloggerId &&
        (!query.storeId || video.storeIds.includes(query.storeId)) &&
        video.status === 'published'
      )
      .sort((left, right) => right.updatedAt - left.updatedAt)
      .map(cloneVisitVideo);
  }

  async getHomeFeed(query: StoreQuery = {}): Promise<HomeFeed> {
    const stores = await this.listStores(query);
    const bloggers = await this.listBloggers();
    const storeIds = new Set(stores.map((store) => store.id));
    const videos = [...VISIT_VIDEOS]
      .filter((video) => video.status === 'published' && video.storeIds.some((id) => storeIds.has(id)))
      .map(cloneVisitVideo);
    return {
      stores,
      bloggers,
      videos,
      favoriteStoreIds: this.favoriteStoreIds(),
      favoriteStatuses: this.favoriteEntries()
    };
  }

  private async resolveVideoStores(
    videos: readonly VisitVideo[],
    fallback: readonly Store[]
  ): Promise<Store[]> {
    const ids = new Set<string>(fallback.map((store) => store.id));
    for (const video of videos) {
      for (const storeId of video.storeIds) ids.add(storeId);
    }
    const stores = await Promise.all([...ids].map((storeId) => this.getStore(storeId)));
    return stores.filter((store): store is Store => store.status === 'published');
  }

  async getStoreDetail(id: string): Promise<StoreDetailFeed> {
    const store = await this.getStore(id);
    const bloggers = await Promise.all(store.bloggerIds.map((bloggerId) => this.getBlogger(bloggerId)));
    const videos = [...VISIT_VIDEOS]
      .filter((video) => video.status === 'published' && video.storeIds.includes(id))
      .map(cloneVisitVideo);
    const stores = await this.resolveVideoStores(videos, [store]);
    return { store, bloggers, videos, favoriteStoreIds: this.favoriteStoreIds(), stores };
  }

  async getBloggerDetail(id: string): Promise<BloggerDetailFeed> {
    const blogger = await this.getBlogger(id);
    const stores = await Promise.all(blogger.storeIds.map((storeId) => this.getStore(storeId)));
    const videos = [...VISIT_VIDEOS]
      .filter((video) => video.status === 'published' && video.bloggerId === id)
      .map(cloneVisitVideo);
    return { blogger, stores, videos, favoriteStoreIds: this.favoriteStoreIds() };
  }
}

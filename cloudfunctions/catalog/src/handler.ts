import { distanceMeters } from '../../../miniprogram/services/distance';
import { CloudFunctionError } from '../../shared/errors';
import { handleEnvelope, type CloudEnvelope } from '../../shared/envelope';
import { hashOpenId } from '../../shared/identity';
import type { Blogger, CloudFunctionContext, PageResult, Store, VisitVideo } from '../../shared/types';
import { allowedSort, asRecord, optionalBoolean, optionalText, pageNumber, pageSize, requiredAction, requiredId } from '../../shared/validation';
import type { CatalogDataSource } from './catalog-data-source';

const normalize = (value: string) => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('zh-CN');

function ownerIdOf(context: CloudFunctionContext): string {
  return context.openId ? hashOpenId(context.openId) : '';
}
function exactKeys(record: Record<string, unknown>, allowed: readonly string[]): void {
  const allowedKeys = new Set(allowed);
  if (Object.keys(record).some((key) => !allowedKeys.has(key))) {
    throw new CloudFunctionError('INVALID_ARGUMENT', '查询包含不允许的字段');
  }
}
function paginate<T>(items: T[], page: number, size: number): PageResult<T> { const start = (page - 1) * size; return { items: items.slice(start, start + size), page, pageSize: size, hasMore: start + size < items.length }; }

function parseRegionList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => String(item).split(',')).map((item) => item.trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value.split(',').map((item) => item.trim()).filter(Boolean);
  }
  return [];
}
async function readCatalog<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch {
    throw new CloudFunctionError('UNAVAILABLE', '目录服务暂时不可用');
  }
}
export function handleCatalog(event: unknown, context: CloudFunctionContext, source: CatalogDataSource): Promise<CloudEnvelope<unknown>> {
  return handleEnvelope(context.requestId, async () => {
    const input = asRecord(event); const action = requiredAction(input.action);
    if (action === 'getStore') { const id = requiredId(input.id); const value = await readCatalog(() => source.getPublishedStore(id)); if (!value || value.status !== 'published') throw new CloudFunctionError('NOT_FOUND', '没有找到对应内容'); return value; }
    if (action === 'getBlogger') { const id = requiredId(input.id); const value = await readCatalog(() => source.getPublishedBlogger(id)); if (!value || value.status !== 'published') throw new CloudFunctionError('NOT_FOUND', '没有找到对应内容'); return value; }
    if (action === 'listVisitVideos') {
      const query = asRecord(input.query, '查询');
      exactKeys(query, ['bloggerId', 'storeId', 'page', 'pageSize']);
      const bloggerId = requiredId(query.bloggerId);
      const storeId = query.storeId === undefined ? undefined : requiredId(query.storeId);
      const page = pageNumber(query.page);
      const size = pageSize(query.pageSize);
      const values = await readCatalog(() => source.listPublishedVisitVideos(bloggerId));
      const items = values
        .filter((video) => video.status === 'published'
          && video.bloggerId === bloggerId
          && (storeId === undefined || video.storeIds.includes(storeId)))
        .sort((left, right) => right.updatedAt - left.updatedAt);
      return paginate<VisitVideo>(items, page, size);
    }
    if (action === 'getHomeFeed') {
      const query = input.query === undefined ? {} : asRecord(input.query, '查询');
      const search = normalize(optionalText(query.search, 80));
      const page = pageNumber(query.page);
      const size = pageSize(query.pageSize);
      // 地图视图需要全部匹配门店（按比例尺在客户端分级聚类），列表视图仍分页。
      // 注意：listDocuments() 本来就已循环翻页取全量，因此这里不新增数据库查询，
      // 只是不再把结果截断到 20 条。
      const returnAll = optionalBoolean(query.all) === true;
      const city = optionalText(query.cityName, 40);
      const localOnly = optionalBoolean(query.localOnly);
      const sort = allowedSort(query.sort, ['latest', 'distance'] as const, 'latest');
      const origin = query.origin === undefined ? null : asRecord(query.origin, '位置');
      const latitude = origin?.latitude; const longitude = origin?.longitude;
      if (sort === 'distance' && (typeof latitude !== 'number' || typeof longitude !== 'number')) throw new CloudFunctionError('INVALID_ARGUMENT', '距离排序需要有效位置');
      const [stores, favoriteEntries] = await Promise.all([
        readCatalog(() => source.listStoreCandidates({ cityName: city, localOnly, search })),
        readCatalog(() => source.listFavoriteEntries(ownerIdOf(context)))
      ]);
      let items = stores.filter((store) => store.status === 'published'
        && (!search || normalize([store.name, store.category, store.cityName, store.address, ...store.tags].join(' ')).includes(search))
        && (!city || store.cityName === city)
        && (localOnly !== true || store.isLocalSpecialty));
      items = [...items].sort((a, b) => sort === 'distance'
        ? distanceMeters({ latitude: latitude as number, longitude: longitude as number }, a) - distanceMeters({ latitude: latitude as number, longitude: longitude as number }, b)
        : b.updatedAt - a.updatedAt);
      const pageStores = returnAll ? items : paginate<Store>(items, page, size).items;
      // 「最新」视图的卡片由「门店 × 视频」展开，所以只取首屏门店的视频会让列表
      // 翻页翻不出新内容（生产 98 家门店、72 个已发布视频，首屏 20 家只覆盖 8 个）。
      // 因此列表要翻页时用 allVideos 取全部已发布视频，由客户端分页渲染。
      const allVideos = optionalBoolean(query.allVideos) === true;
      const videos = allVideos
        ? (await readCatalog(() => source.listAllPublishedVisitVideos()))
          .filter((video) => video.status === 'published')
        : await (async () => {
          // 否则 videos 只覆盖列表首屏（地图不用 videos），避免单次响应体过大
          const firstScreenStores = returnAll ? items.slice(0, size) : pageStores;
          const videoScope = new Set(firstScreenStores.map((store) => store.id));
          return (await readCatalog(() => source.listPublishedVisitVideosByStoreIds([...videoScope])))
            .filter((video) => video.status === 'published' && video.storeIds.some((storeId) => videoScope.has(storeId)));
        })();
      const bloggerIds = [...new Set([
        ...pageStores.flatMap((store) => store.bloggerIds),
        ...videos.map((video) => video.bloggerId)
      ])];
      const bloggers = (await readCatalog(() => source.listBloggersByIds(bloggerIds)))
        .filter((blogger) => blogger.status === 'published');
      return {
        stores: pageStores,
        bloggers,
        videos,
        favoriteStoreIds: favoriteEntries.map((entry) => entry.storeId),
        favoriteStatuses: favoriteEntries
      };
    }
    if (action === 'getStoreDetail') {
      const id = requiredId(input.id);
      const store = await readCatalog(() => source.getPublishedStore(id));
      if (!store || store.status !== 'published') throw new CloudFunctionError('NOT_FOUND', '没有找到对应内容');
      const [videos, bloggers, favoriteEntries] = await Promise.all([
        readCatalog(() => source.listPublishedVisitVideosByStoreIds([id])),
        readCatalog(() => source.listBloggersByIds(store.bloggerIds)),
        readCatalog(() => source.listFavoriteEntries(ownerIdOf(context)))
      ]);
      const publishedVideos = videos.filter((video) => video.status === 'published' && video.storeIds.includes(id));
      const videoStoreIds = new Set<string>([id]);
      for (const video of publishedVideos) {
        for (const storeId of video.storeIds) videoStoreIds.add(storeId);
      }
      const stores = await readCatalog(() => source.listStoresByIds([...videoStoreIds]));
      return {
        store,
        bloggers: bloggers.filter((blogger) => blogger.status === 'published' && store.bloggerIds.includes(blogger.id)),
        videos: publishedVideos,
        favoriteStoreIds: favoriteEntries.map((entry) => entry.storeId),
        stores: stores.filter((store) => store.status === 'published' && videoStoreIds.has(store.id))
      };
    }
    if (action === 'getBloggerDetail') {
      const id = requiredId(input.id);
      const blogger = await readCatalog(() => source.getPublishedBlogger(id));
      if (!blogger || blogger.status !== 'published') throw new CloudFunctionError('NOT_FOUND', '没有找到对应内容');
      const [videos, stores, favoriteEntries] = await Promise.all([
        readCatalog(() => source.listPublishedVisitVideos(id)),
        readCatalog(() => source.listStoresByIds(blogger.storeIds)),
        readCatalog(() => source.listFavoriteEntries(ownerIdOf(context)))
      ]);
      return {
        blogger,
        stores: stores.filter((store) => store.status === 'published' && blogger.storeIds.includes(store.id)),
        videos: videos.filter((video) => video.status === 'published' && video.bloggerId === id),
        favoriteStoreIds: favoriteEntries.map((entry) => entry.storeId)
      };
    }
    const query = input.query === undefined ? {} : asRecord(input.query, '查询'); const search = normalize(optionalText(query.search, 80)); const page = pageNumber(query.page); const size = pageSize(query.pageSize);
    if (action === 'listStores') {
      const city = optionalText(query.cityName, 40); const localOnly = optionalBoolean(query.localOnly); const sort = allowedSort(query.sort, ['latest', 'distance'] as const, 'latest');
      const origin = query.origin === undefined ? null : asRecord(query.origin, '位置');
      const latitude = origin?.latitude; const longitude = origin?.longitude;
      if (sort === 'distance' && (typeof latitude !== 'number' || typeof longitude !== 'number')) throw new CloudFunctionError('INVALID_ARGUMENT', '距离排序需要有效位置');
      let items = (await readCatalog(() => source.listStoreCandidates({ cityName: city, localOnly, search }))).filter((store) => store.status === 'published' && (!search || normalize([store.name, store.category, store.cityName, store.address, ...store.tags].join(' ')).includes(search)) && (!city || store.cityName === city) && (localOnly !== true || store.isLocalSpecialty));
      items = [...items].sort((a,b) => sort === 'distance' ? distanceMeters({ latitude: latitude as number, longitude: longitude as number }, a) - distanceMeters({ latitude: latitude as number, longitude: longitude as number }, b) : b.updatedAt - a.updatedAt);
      return paginate<Store>(items, page, size);
    }
    if (action === 'listBloggers') {
      const regions = parseRegionList(query.region);
      const sort = allowedSort(query.sort, ['updated', 'region'] as const, 'updated');
      let items = (await readCatalog(() => source.listBloggerCandidates({ regions, search })))
        .filter((blogger) => blogger.status === 'published'
          && (!search || normalize([blogger.name, blogger.bio, ...blogger.regions].join(' ')).includes(search))
          && (regions.length === 0 || regions.some((item) => blogger.regions.includes(item))));
      items = [...items].sort((a, b) => sort === 'region' && regions.length > 0
        ? Number(regions.some((item) => b.regions.includes(item))) - Number(regions.some((item) => a.regions.includes(item))) || b.updatedAt - a.updatedAt
        : b.updatedAt - a.updatedAt);
      return paginate<Blogger>(items, page, size);
    }
    throw new CloudFunctionError('INVALID_ARGUMENT', '不支持的操作');
  });
}

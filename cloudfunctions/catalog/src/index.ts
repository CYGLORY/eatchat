import { randomUUID } from 'node:crypto';
import cloud from 'wx-server-sdk';
import type { FavoriteEntry } from '../../../miniprogram/models/favorite';
import type { Blogger, Store, VisitVideo } from '../../shared/types';
import {
  parseBloggerDocument,
  parseStoreDocument,
  parseVisitVideoDocument
} from '../../shared/catalog-documents';
import { createCollectionNamespace, type LogicalCollectionName } from '../../shared/collection-namespace';
import { readEnvironmentKind } from '../../shared/environment';
import { CloudFunctionError } from '../../shared/errors';
import type { CatalogDataSource } from './catalog-data-source';
import { handleCatalog } from './handler';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });
const database = cloud.database();
const command = database.command;
const batchSize = 100;

function collectionName(name: LogicalCollectionName): string {
  return createCollectionNamespace(readEnvironmentKind(process.env.APP_ENV_KIND)).collection(name);
}

interface QueryResult {
  data: unknown[];
}

interface Query {
  get(): Promise<unknown> | void | string;
}

function unavailable(): CloudFunctionError {
  return new CloudFunctionError('UNAVAILABLE', '目录服务暂时不可用');
}

function isQueryResult(value: unknown): value is QueryResult {
  return typeof value === 'object' && value !== null && 'data' in value && Array.isArray(value.data);
}

function escapeSearchText(value: string): string {
  return value.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
}

function toStore(value: unknown): Store {
  const document = parseStoreDocument(value);
  return {
    id: document._id,
    name: document.name,
    category: document.category,
    averagePriceCents: document.averagePriceCents,
    cityName: document.cityName,
    cityCode: document.cityCode,
    address: document.address,
    imagePath: document.imagePath,
    bloggerIds: document.bloggerIds,
    tags: document.tags,
    ...(document.poiTags === undefined ? {} : { poiTags: document.poiTags }),
    isLocalSpecialty: document.isLocalSpecialty,
    latitude: document.latitude,
    longitude: document.longitude,
    coordinateSystem: document.coordinateSystem,
    dataSource: document.dataSource,
    ...(document.businessHours === undefined ? {} : { businessHours: document.businessHours }),
    status: document.status,
    revision: document.revision,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt
  };
}

function toBlogger(value: unknown): Blogger {
  const document = parseBloggerDocument(value);
  return {
    id: document._id,
    name: document.name,
    bio: document.bio,
    avatarPath: document.avatarPath,
    followerLabel: document.followerLabel,
    ...(document.platform === undefined ? {} : {
      platform: document.platform,
      platformAccountId: document.platformAccountId,
      platformUrl: document.platformUrl,
      followerCount: document.followerCount,
      followerCountUpdatedAt: document.followerCountUpdatedAt
    }),
    regions: document.regions,
    storeIds: document.storeIds,
    status: document.status,
    revision: document.revision,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt
  };
}

function toVisitVideo(value: unknown): VisitVideo {
  const document = parseVisitVideoDocument(value);
  return {
    id: document._id,
    platform: document.platform,
    bvid: document.bvid,
    sourceUrl: document.sourceUrl,
    coverPath: document.coverPath,
    ...(document.title === undefined ? {} : {
      title: document.title,
      viewCount: document.viewCount,
      publishedAt: document.publishedAt
    }),
    bloggerId: document.bloggerId,
    storeIds: document.storeIds,
    status: document.status,
    revision: document.revision,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt
  };
}

async function executeQuery(query: Query): Promise<QueryResult> {
  try {
    const result = await query.get();
    if (!isQueryResult(result)) {
      throw unavailable();
    }
    return result;
  } catch (error) {
    if (error instanceof CloudFunctionError) {
      throw error;
    }
    throw unavailable();
  }
}

async function listDocuments(collectionName: string, condition: Record<string, unknown>): Promise<unknown[]> {
  const documents: unknown[] = [];
  for (let skip = 0; ; skip += batchSize) {
    const result = await executeQuery(database.collection(collectionName).where(condition).limit(batchSize).skip(skip));
    documents.push(...result.data);
    if (result.data.length < batchSize) {
      return documents;
    }
  }
}

async function findPublishedDocument(collectionName: string, id: string): Promise<unknown | null> {
  const result = await executeQuery(database.collection(collectionName).where({ _id: id, status: 'published' }).limit(1));
  return result.data[0] ?? null;
}

const source: CatalogDataSource = {
  async listStoreCandidates(query) {
    const condition: Record<string, unknown> = { status: 'published' };
    if (query.cityName) condition.cityName = query.cityName;
    if (query.localOnly === true) condition.isLocalSpecialty = true;
    if (query.search) condition.searchText = database.RegExp({ regexp: escapeSearchText(query.search), options: 'i' });
    return (await listDocuments(collectionName('stores'), condition)).map(toStore);
  },
  async getPublishedStore(id) {
    const document = await findPublishedDocument(collectionName('stores'), id);
    return document === null ? null : toStore(document);
  },
  async listBloggerCandidates(query) {
    const condition: Record<string, unknown> = { status: 'published' };
    if (query.regions.length > 0) condition.regions = database.RegExp({ regexp: escapeSearchText(query.regions.join('|')), options: 'i' });
    if (query.search) condition.searchText = database.RegExp({ regexp: escapeSearchText(query.search), options: 'i' });
    return (await listDocuments(collectionName('bloggers'), condition)).map(toBlogger);
  },
  async getPublishedBlogger(id) {
    const document = await findPublishedDocument(collectionName('bloggers'), id);
    return document === null ? null : toBlogger(document);
  },
  async listPublishedVisitVideos(bloggerId) {
    return (await listDocuments(collectionName('visit_videos'), {
      bloggerId,
      status: 'published'
    })).map(toVisitVideo);
  },
  async listAllPublishedVisitVideos() {
    return (await listDocuments(collectionName('visit_videos'), { status: 'published' })).map(toVisitVideo);
  },
  async listBloggersByIds(ids) {
    if (ids.length === 0) return [];
    return (await listDocuments(collectionName('bloggers'), {
      _id: command.in(ids),
      status: 'published'
    })).map(toBlogger);
  },
  async listStoresByIds(ids) {
    if (ids.length === 0) return [];
    return (await listDocuments(collectionName('stores'), {
      _id: command.in(ids),
      status: 'published'
    })).map(toStore);
  },
  async listPublishedVisitVideosByStoreIds(storeIds) {
    if (storeIds.length === 0) return [];
    return (await listDocuments(collectionName('visit_videos'), {
      storeIds: command.in(storeIds),
      status: 'published'
    })).map(toVisitVideo);
  },
  async listFavoriteEntries(ownerId) {
    if (!ownerId) return [];
    const documents = await listDocuments(collectionName('favorites'), { ownerId });
    return documents.reduce<FavoriteEntry[]>((entries, value) => {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return entries;
      const storeId = Reflect.get(value, 'storeId');
      if (typeof storeId !== 'string' || !storeId || entries.some((entry) => entry.storeId === storeId)) {
        return entries;
      }
      entries.push({
        storeId,
        status: Reflect.get(value, 'status') === 'visited' ? 'visited' : 'want'
      });
      return entries;
    }, []);
  }
};
export const main = (event: unknown) => handleCatalog(event, { openId: cloud.getWXContext().OPENID, requestId: randomUUID() }, source);

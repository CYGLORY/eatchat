import type { CatalogStatus, CoordinateSystem } from '../../miniprogram/models/catalog';
import type { Blogger } from '../../miniprogram/models/blogger';
import type { Store } from '../../miniprogram/models/store';
import type { VisitVideo } from '../../miniprogram/models/visit-video';
import { CloudFunctionError } from './errors';
import { asRecord } from './validation';

export interface StoredStoreDocument extends Omit<Store, 'id'> {
  _id: string;
  searchText: string;
}

export interface StoredBloggerDocument extends Omit<Blogger, 'id'> {
  _id: string;
  searchText: string;
}

export interface StoredVisitVideoDocument extends Omit<VisitVideo, 'id'> {
  _id: string;
}

export interface StoreSearchFields {
  name: string;
  category: string;
  cityName: string;
  address: string;
  tags: readonly string[];
  poiTags?: readonly string[];
}

function invalidDocument(field: string): never {
  throw new CloudFunctionError('INVALID_ARGUMENT', `目录文档字段无效：${field}`);
}

function parseText(record: Record<string, unknown>, field: string, minLength: number, maxLength: number): string {
  const value = record[field];
  if (typeof value !== 'string') {
    return invalidDocument(field);
  }

  const normalized = value.trim();
  if (normalized.length < minLength || normalized.length > maxLength) {
    return invalidDocument(field);
  }
  return normalized;
}

function parseTextArray(record: Record<string, unknown>, field: string, maximumItems: number, maximumItemLength: number): string[] {
  const value = record[field];
  if (!Array.isArray(value) || value.length > maximumItems) {
    return invalidDocument(field);
  }

  return value.map((item, index) => {
    if (typeof item !== 'string') {
      return invalidDocument(`${field}[${index}]`);
    }
    const normalized = item.trim();
    if (!normalized || normalized.length > maximumItemLength) {
      return invalidDocument(`${field}[${index}]`);
    }
    return normalized;
  });
}

function parseFiniteNumber(record: Record<string, unknown>, field: string, minimum: number, maximum: number): number {
  const value = record[field];
  if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum || value > maximum) {
    return invalidDocument(field);
  }
  return value;
}

function parseTimestamp(record: Record<string, unknown>, field: string): number {
  const value = parseFiniteNumber(record, field, 0, Number.MAX_SAFE_INTEGER);
  if (!Number.isInteger(value)) {
    return invalidDocument(field);
  }
  return value;
}

function parseRevision(record: Record<string, unknown>): number {
  const revision = parseFiniteNumber(record, 'revision', 1, Number.MAX_SAFE_INTEGER);
  if (!Number.isInteger(revision)) {
    return invalidDocument('revision');
  }
  return revision;
}

function parseNonNegativeInteger(record: Record<string, unknown>, field: string): number {
  const value = parseFiniteNumber(record, field, 0, Number.MAX_SAFE_INTEGER);
  if (!Number.isSafeInteger(value)) {
    return invalidDocument(field);
  }
  return value;
}

function parseCatalogStatus(record: Record<string, unknown>): CatalogStatus {
  const status = record.status;
  if (status === 'draft' || status === 'published' || status === 'offline') {
    return status;
  }
  return invalidDocument('status');
}

function parseCoordinateSystem(record: Record<string, unknown>): CoordinateSystem {
  if (record.coordinateSystem === 'gcj02') {
    return 'gcj02';
  }
  return invalidDocument('coordinateSystem');
}

function parseBoolean(record: Record<string, unknown>, field: string): boolean {
  const value = record[field];
  if (typeof value !== 'boolean') {
    return invalidDocument(field);
  }
  return value;
}

function parseNullablePrice(record: Record<string, unknown>): number | null {
  const price = record.averagePriceCents;
  if (price === null) {
    return null;
  }
  if (typeof price !== 'number' || !Number.isFinite(price) || !Number.isInteger(price) || price < 0 || price > Number.MAX_SAFE_INTEGER) {
    return invalidDocument('averagePriceCents');
  }
  return price;
}

function normalizeSearchPart(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function buildStoreSearchText(value: StoreSearchFields): string {
  // 平台标签与百度 POI 分类都参与门店搜索（如按“火锅”“江浙菜”检索）
  return [
    value.name,
    value.category,
    value.cityName,
    value.address,
    ...value.tags,
    ...(value.poiTags ?? [])
  ]
    .map(normalizeSearchPart)
    .filter(Boolean)
    .join(' ');
}

export function buildBloggerSearchText(value: Pick<Blogger, 'name' | 'bio' | 'regions'>): string {
  return [value.name, value.bio, ...value.regions]
    .map(normalizeSearchPart)
    .filter(Boolean)
    .join(' ');
}

export function toStoredStoreDocument(value: Store): StoredStoreDocument {
  const { id, ...document } = value;
  return parseStoreDocument({
    _id: id,
    ...document,
    searchText: buildStoreSearchText(value)
  });
}

export function toStoredBloggerDocument(value: Blogger): StoredBloggerDocument {
  const { id, ...document } = value;
  return parseBloggerDocument({
    _id: id,
    ...document,
    searchText: buildBloggerSearchText(value)
  });
}

export function toStoredVisitVideoDocument(value: VisitVideo): StoredVisitVideoDocument {
  const { id, ...document } = value;
  return parseVisitVideoDocument({ _id: id, ...document });
}

export function parseStoreDocument(value: unknown): StoredStoreDocument {
  const record = asRecord(value, '门店文档');
  const name = parseText(record, 'name', 1, 120);
  const category = parseText(record, 'category', 1, 60);
  const cityName = parseText(record, 'cityName', 1, 60);
  const address = parseText(record, 'address', 1, 240);
  const tags = parseTextArray(record, 'tags', 20, 30);
  const createdAt = parseTimestamp(record, 'createdAt');
  const updatedAt = parseTimestamp(record, 'updatedAt');
  if (createdAt > updatedAt) {
    return invalidDocument('updatedAt');
  }

  const document: StoredStoreDocument = {
    _id: parseText(record, '_id', 1, 100),
    name,
    category,
    averagePriceCents: parseNullablePrice(record),
    cityName,
    ...(record.cityCode === undefined ? {} : { cityCode: parseText(record, 'cityCode', 1, 20) }),
    address,
    imagePath: parseText(record, 'imagePath', 1, 500),
    bloggerIds: parseTextArray(record, 'bloggerIds', 100, 100),
    tags,
    // poiTags 为可选字段：兼容本次改动之前写入的存量文档（无该字段）
    ...(record.poiTags === undefined ? {} : { poiTags: parseTextArray(record, 'poiTags', 20, 30) }),
    isLocalSpecialty: parseBoolean(record, 'isLocalSpecialty'),
    latitude: parseFiniteNumber(record, 'latitude', -90, 90),
    longitude: parseFiniteNumber(record, 'longitude', -180, 180),
    coordinateSystem: parseCoordinateSystem(record),
    dataSource: parseText(record, 'dataSource', 1, 100),
    ...(record.businessHours === undefined
      ? {}
      : { businessHours: parseText(record, 'businessHours', 1, 120) }),
    status: parseCatalogStatus(record),
    revision: parseRevision(record),
    createdAt,
    updatedAt,
    searchText: parseText(record, 'searchText', 1, 1000)
  };
  return document;
}

export function parseBloggerDocument(value: unknown): StoredBloggerDocument {
  const record = asRecord(value, '博主文档');
  const createdAt = parseTimestamp(record, 'createdAt');
  const updatedAt = parseTimestamp(record, 'updatedAt');
  if (createdAt > updatedAt) {
    return invalidDocument('updatedAt');
  }

  const platformFields = parseBloggerPlatformFields(record);

  return {
    _id: parseText(record, '_id', 1, 100),
    name: parseText(record, 'name', 1, 120),
    bio: parseText(record, 'bio', 0, 500),
    avatarPath: parseText(record, 'avatarPath', 1, 500),
    followerLabel: parseText(record, 'followerLabel', 0, 60),
    ...platformFields,
    regions: parseTextArray(record, 'regions', 30, 60),
    storeIds: parseTextArray(record, 'storeIds', 100, 100),
    status: parseCatalogStatus(record),
    revision: parseRevision(record),
    createdAt,
    updatedAt,
    searchText: parseText(record, 'searchText', 1, 1000)
  };
}

function parseBloggerPlatformFields(
  record: Record<string, unknown>
): Partial<Pick<Blogger,
  'platform' | 'platformAccountId' | 'platformUrl' | 'followerCount' | 'followerCountUpdatedAt'>> {
  const fieldNames = [
    'platform',
    'platformAccountId',
    'platformUrl',
    'followerCount',
    'followerCountUpdatedAt'
  ] as const;
  const presentCount = fieldNames.filter((field) => record[field] !== undefined).length;
  if (presentCount === 0) return {};
  if (presentCount !== fieldNames.length) return invalidDocument('platform');
  if (record.platform !== 'bilibili') return invalidDocument('platform');

  const platformAccountId = parseText(record, 'platformAccountId', 1, 32);
  if (!/^\d+$/.test(platformAccountId)) return invalidDocument('platformAccountId');
  const platformUrl = parseText(record, 'platformUrl', 1, 500);
  if (platformUrl !== `https://space.bilibili.com/${platformAccountId}`) {
    return invalidDocument('platformUrl');
  }

  return {
    platform: 'bilibili',
    platformAccountId,
    platformUrl,
    followerCount: parseNonNegativeInteger(record, 'followerCount'),
    followerCountUpdatedAt: parseTimestamp(record, 'followerCountUpdatedAt')
  };
}

function parseVisitVideoMetadataFields(
  record: Record<string, unknown>
): Partial<Pick<VisitVideo, 'title' | 'viewCount' | 'publishedAt'>> {
  const fieldNames = ['title', 'viewCount', 'publishedAt'] as const;
  const presentCount = fieldNames.filter((field) => record[field] !== undefined).length;
  if (presentCount === 0) return {};
  if (presentCount !== fieldNames.length) return invalidDocument('title');

  const title = parseText(record, 'title', 1, 200);
  const viewCount = parseNonNegativeInteger(record, 'viewCount');
  const publishedAt = parseTimestamp(record, 'publishedAt');

  return { title, viewCount, publishedAt };
}

export function parseVisitVideoDocument(value: unknown): StoredVisitVideoDocument {
  const record = asRecord(value, '探店视频文档');
  const bvid = parseText(record, 'bvid', 12, 12);
  if (!/^BV[0-9A-Za-z]{10}$/.test(bvid)) return invalidDocument('bvid');
  const id = parseText(record, '_id', 1, 100);
  if (id !== `video-bilibili-${bvid}`) return invalidDocument('_id');
  const sourceUrl = parseText(record, 'sourceUrl', 1, 500);
  if (sourceUrl !== `https://www.bilibili.com/video/${bvid}`) {
    return invalidDocument('sourceUrl');
  }
  if (record.platform !== 'bilibili') return invalidDocument('platform');
  const storeIds = parseTextArray(record, 'storeIds', 100, 100);
  if (storeIds.length === 0 || new Set(storeIds).size !== storeIds.length) {
    return invalidDocument('storeIds');
  }
  const createdAt = parseTimestamp(record, 'createdAt');
  const updatedAt = parseTimestamp(record, 'updatedAt');
  if (createdAt > updatedAt) return invalidDocument('updatedAt');

  return {
    _id: id,
    platform: 'bilibili',
    bvid,
    sourceUrl,
    coverPath: parseText(record, 'coverPath', 1, 500),
    ...parseVisitVideoMetadataFields(record),
    bloggerId: parseText(record, 'bloggerId', 1, 100),
    storeIds,
    status: parseCatalogStatus(record),
    revision: parseRevision(record),
    createdAt,
    updatedAt
  };
}

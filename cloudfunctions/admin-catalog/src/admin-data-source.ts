import type {
  AdminAuditPage,
  AdminAuditQuery,
  AdminCatalogPage,
  AdminCatalogQuery,
  AdminDashboard,
  AdminFeedbackPage,
  AdminFeedbackQuery,
  AdminListQuery,
  AdminListRecord,
  AdminVisitVideoPage
} from '../../shared/admin-types';
import type { Blogger } from '../../../miniprogram/models/blogger';
import type { CatalogStatus } from '../../../miniprogram/models/catalog';
import type { Store } from '../../../miniprogram/models/store';
import type { VisitVideo } from '../../../miniprogram/models/visit-video';
import { parseAdminDocument, type StoredAdminDocument } from '../../shared/admin-documents';
import { parseAuditDocument, type StoredAuditDocument } from '../../shared/audit-documents';
import {
  parseBloggerDocument,
  parseStoreDocument,
  parseVisitVideoDocument,
  type StoredBloggerDocument,
  type StoredStoreDocument,
  type StoredVisitVideoDocument
} from '../../shared/catalog-documents';
import {
  parseImageDocument,
  toImage,
  type Image,
  type ImageAssociationType,
  type ImageDirectory,
  type ImageStatus,
  type StoredImageDocument
} from '../../shared/image-documents';
import type { EnvironmentKind } from '../../shared/database-schema';
import { createCollectionNamespace, type CollectionNamespace, type LogicalCollectionName } from '../../shared/collection-namespace';
import { CloudFunctionError } from '../../shared/errors';
import { parseStoreFeedbackDocument, toStoreFeedback, type StoredStoreFeedbackDocument } from '../../shared/feedback-documents';
import { parseSystemEnvironmentMeta } from '../../shared/system-documents';

export interface AdminTransaction {
  getStore(id: string): Promise<Store | null>;
  getBlogger(id: string): Promise<Blogger | null>;
  getVisitVideo(id: string): Promise<VisitVideo | null>;
  findVisitVideoByBloggerId(bloggerId: string): Promise<VisitVideo | null>;
  findVisitVideoReferencingStore(storeId: string): Promise<VisitVideo | null>;
  findImageReferences(fileIds: string[]): Promise<ImageReferenceMap>;
  findImageByAssociation(associationType: ImageAssociationType, associationId: string): Promise<Image | null>;
  getImage(id: string): Promise<Image | null>;
  putImage(value: StoredImageDocument): Promise<void>;
  removeImage(id: string): Promise<void>;
  putStore(value: StoredStoreDocument): Promise<void>;
  putBlogger(value: StoredBloggerDocument): Promise<void>;
  putVisitVideo(value: StoredVisitVideoDocument): Promise<void>;
  removeStore(id: string): Promise<void>;
  removeBlogger(id: string): Promise<void>;
  removeVisitVideo(id: string): Promise<void>;
  getAdmin(id: string): Promise<StoredAdminDocument | null>;
  putAdmin(value: StoredAdminDocument): Promise<void>;
  countEnabledSuperAdmins(): Promise<number>;
  getAudit(id: string): Promise<StoredAuditDocument | null>;
  putAudit(value: StoredAuditDocument): Promise<void>;
}

export interface AdminImageItem {
  id: string;
  fileId: string;
  directory: ImageDirectory;
  title: string;
  associationType: ImageAssociationType | null;
  associationId: string | null;
  associationName: string | null;
  status: ImageStatus;
  revision: number;
  updatedAt: number;
}

export interface AdminImageQuery {
  page?: number;
  pageSize?: number;
  directory?: ImageDirectory;
  associationType?: ImageAssociationType | null;
  status?: ImageStatus;
}

export interface AdminImagePage {
  items: AdminImageItem[];
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface ImageReferenceItem {
  id: string;
  name: string;
}

export interface ImageVideoReferenceItem {
  id: string;
  bvid: string;
  title: string;
}

/** 按云端文件ID反查被哪些博主 / 探店视频 / 门店引用 */
export interface ImageReferences {
  bloggers: ImageReferenceItem[];
  videos: ImageVideoReferenceItem[];
  stores: ImageReferenceItem[];
}

export type ImageReferenceMap = Record<string, ImageReferences>;

export interface AdminDataSource {
  getAdmin(id: string): Promise<StoredAdminDocument | null>;
  getEnvironmentKind(): Promise<EnvironmentKind | null>;
  getDashboard(): Promise<AdminDashboard>;
  listStores(query: AdminCatalogQuery): Promise<AdminCatalogPage>;
  listBloggers(query: AdminCatalogQuery): Promise<AdminCatalogPage>;
  listVisitVideos(query: AdminCatalogQuery): Promise<AdminVisitVideoPage>;
  getStore(id: string): Promise<Store | null>;
  getBlogger(id: string): Promise<Blogger | null>;
  getVisitVideo(id: string): Promise<VisitVideo | null>;
  getImage(id: string): Promise<Image | null>;
  listImages(query: AdminImageQuery): Promise<AdminImagePage>;
  findBloggerByPlatformAccountId(platformAccountId: string): Promise<Blogger | null>;
  findStoreByNameAndCity(name: string, cityName: string): Promise<Store | null>;
  findVisitVideoByBvid(bvid: string): Promise<VisitVideo | null>;
  findVisitVideoByBloggerId(bloggerId: string): Promise<VisitVideo | null>;
  findVisitVideoReferencingStore(storeId: string): Promise<VisitVideo | null>;
  findImageReferences(fileIds: string[]): Promise<ImageReferenceMap>;
  listAuditLogs(query: AdminAuditQuery): Promise<AdminAuditPage>;
  listFeedback(query: AdminFeedbackQuery): Promise<AdminFeedbackPage>;
  reviewFeedback(
    id: string,
    status: 'resolved' | 'rejected',
    handleNote: string | undefined,
    adminId: string,
    now: number
  ): Promise<void>;
  listAdmins(query: AdminListQuery): Promise<{
    items: AdminListRecord[];
    page: number;
    pageSize: number;
    hasMore: boolean;
  }>;
  transaction<T>(work: (tx: AdminTransaction) => Promise<T>): Promise<T>;
}

export interface AdminQuery {
  where(condition: Record<string, unknown>): AdminQuery;
  orderBy(field: string, direction: 'asc' | 'desc'): AdminQuery;
  skip(value: number): AdminQuery;
  limit(value: number): AdminQuery;
  get(): Promise<unknown>;
  count(): Promise<unknown>;
  doc(id: string): {
    get(): Promise<unknown>;
    set(value: { data: Record<string, unknown> }): Promise<unknown>;
    remove(): Promise<unknown>;
  };
}

export interface AdminDatabase {
  collection(name: string): AdminQuery;
  command: { all(values: readonly unknown[]): unknown; in(values: readonly unknown[]): unknown };
  runTransaction<T>(work: (transaction: Pick<AdminDatabase, 'collection'>) => Promise<T>): Promise<T>;
}

function unavailable(): CloudFunctionError {
  return new CloudFunctionError('UNAVAILABLE', '管理员目录服务暂时不可用');
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function readDocuments(value: unknown, maximumItems: number): unknown[] {
  if (!isPlainRecord(value) || value.errMsg !== 'collection.get:ok'
    || !Array.isArray(value.data) || value.data.length > maximumItems) {
    throw unavailable();
  }
  return value.data;
}

function readDocument(value: unknown): unknown | null {
  if (!isPlainRecord(value) || value.errMsg !== 'document.get:ok'
    || !Object.prototype.hasOwnProperty.call(value, 'data')) {
    throw unavailable();
  }
  return value.data === undefined ? null : value.data as unknown;
}

function readCount(value: unknown): number {
  if (!isPlainRecord(value) || value.errMsg !== 'collection.count:ok'
    || typeof value.total !== 'number'
    || !Number.isSafeInteger(value.total) || value.total < 0) {
    throw unavailable();
  }
  return value.total;
}

function isSetResult(value: unknown, id: string): boolean {
  if (!isPlainRecord(value) || value._id !== id || value.errMsg !== 'document.set:ok') return false;
  const stats = value.stats;
  return isPlainRecord(stats)
    && typeof stats.created === 'number'
    && Number.isSafeInteger(stats.created)
    && stats.created >= 0
    && typeof stats.updated === 'number'
    && Number.isSafeInteger(stats.updated)
    && stats.updated >= 0;
}

function isRemoveResult(value: unknown): boolean {
  if (!isPlainRecord(value) || value.errMsg !== 'document.remove:ok') return false;
  const stats = value.stats;
  return isPlainRecord(stats)
    && typeof stats.removed === 'number'
    && Number.isSafeInteger(stats.removed)
    && stats.removed >= 1;
}

function withoutId(value: Record<string, unknown>): Record<string, unknown> {
  const data = { ...value };
  delete data._id;
  return data;
}

function toStore(value: ReturnType<typeof parseStoreDocument>): Store {
  const { _id, searchText, ...document } = value;
  void searchText;
  return { id: _id, ...document };
}

function toBlogger(value: ReturnType<typeof parseBloggerDocument>): Blogger {
  const { _id, searchText, ...document } = value;
  void searchText;
  return { id: _id, ...document };
}

function toVisitVideo(value: ReturnType<typeof parseVisitVideoDocument>): VisitVideo {
  const { _id, ...document } = value;
  return { id: _id, ...document };
}

async function executeRead<T>(work: () => Promise<unknown>, parse: (value: unknown) => T): Promise<T> {
  try {
    return parse(await work());
  } catch {
    throw unavailable();
  }
}

async function getStore(database: Pick<AdminDatabase, 'collection'>, id: string): Promise<Store | null> {
  return executeRead(
    () => database.collection('stores').doc(id).get(),
    (result) => {
      const value = readDocument(result);
      if (value === null) return null;
      const document = parseStoreDocument(value);
      if (document._id !== id) throw unavailable();
      return toStore(document);
    }
  );
}

async function getBlogger(database: Pick<AdminDatabase, 'collection'>, id: string): Promise<Blogger | null> {
  return executeRead(
    () => database.collection('bloggers').doc(id).get(),
    (result) => {
      const value = readDocument(result);
      if (value === null) return null;
      const document = parseBloggerDocument(value);
      if (document._id !== id) throw unavailable();
      return toBlogger(document);
    }
  );
}

async function getVisitVideo(
  database: Pick<AdminDatabase, 'collection'>,
  id: string
): Promise<VisitVideo | null> {
  return executeRead(
    () => database.collection('visit_videos').doc(id).get(),
    (result) => {
      const value = readDocument(result);
      if (value === null) return null;
      const document = parseVisitVideoDocument(value);
      if (document._id !== id) throw unavailable();
      return toVisitVideo(document);
    }
  );
}

async function getImage(
  database: Pick<AdminDatabase, 'collection'>,
  id: string
): Promise<Image | null> {
  return executeRead(
    () => database.collection('images').doc(id).get(),
    (result) => {
      const value = readDocument(result);
      if (value === null) return null;
      const document = parseImageDocument(value);
      if (document._id !== id) throw unavailable();
      return toImage(document);
    }
  );
}

async function findImageByAssociation(
  database: Pick<AdminDatabase, 'collection'>,
  associationType: ImageAssociationType,
  associationId: string
): Promise<Image | null> {
  return executeRead(
    () => database.collection('images').where({ associationType, associationId }).limit(1).get(),
    (result) => {
      const documents = readDocuments(result, 1);
      if (documents.length === 0) return null;
      return toImage(parseImageDocument(documents[0]));
    }
  );
}

async function putImage(
  database: Pick<AdminDatabase, 'collection'>,
  value: StoredImageDocument
): Promise<void> {
  let document: StoredImageDocument;
  try {
    document = parseImageDocument(value);
  } catch {
    throw unavailable();
  }
  await writeDocument(database, 'images', document._id, document as unknown as Record<string, unknown>);
}

async function removeImage(
  database: Pick<AdminDatabase, 'collection'>,
  id: string
): Promise<void> {
  await removeDocument(database, 'images', id);
}

async function resolveImageAssociationName(
  database: Pick<AdminDatabase, 'collection'>,
  associationType: ImageAssociationType | null,
  associationId: string | null
): Promise<string | null> {
  if (associationType === null || associationId === null) return null;
  if (associationType === 'blogger') {
    const blogger = await getBlogger(database, associationId);
    return blogger?.name ?? null;
  }
  if (associationType === 'video') {
    const video = await getVisitVideo(database, associationId);
    return video?.title ?? null;
  }
  const store = await getStore(database, associationId);
  return store?.name ?? null;
}

async function listImages(
  database: Pick<AdminDatabase, 'collection'>,
  query: AdminImageQuery
): Promise<AdminImagePage> {
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 20;
  try {
    let builder = database.collection('images');
    const condition: Record<string, unknown> = {};
    if (query.directory !== undefined) condition.directory = query.directory;
    if (query.associationType !== undefined) condition.associationType = query.associationType;
    if (query.status !== undefined) condition.status = query.status;
    if (Object.keys(condition).length > 0) builder = builder.where(condition);
    const documents = readDocuments(
      await builder
        .orderBy('updatedAt', 'desc')
        .skip((page - 1) * pageSize)
        .limit(pageSize + 1)
        .get(),
      pageSize + 1
    ).map((value) => toImage(parseImageDocument(value)));
    const items = await Promise.all(
      documents.slice(0, pageSize).map(async (image): Promise<AdminImageItem> => ({
        id: image.id,
        fileId: image.fileId,
        directory: image.directory,
        title: image.title,
        associationType: image.associationType,
        associationId: image.associationId,
        associationName: await resolveImageAssociationName(database, image.associationType, image.associationId),
        status: image.status,
        revision: image.revision,
        updatedAt: image.updatedAt
      }))
    );
    return { items, page, pageSize, hasMore: documents.length > pageSize };
  } catch {
    throw unavailable();
  }
}

async function listFeedback(
  database: Pick<AdminDatabase, 'collection'>,
  query: AdminFeedbackQuery
): Promise<AdminFeedbackPage> {
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 20;
  try {
    let builder = database.collection('store_feedback');
    const condition: Record<string, unknown> = {};
    if (query.status !== undefined) condition.status = query.status;
    if (query.storeId !== undefined) condition.storeId = query.storeId;
    if (Object.keys(condition).length > 0) builder = builder.where(condition);
    const values = readDocuments(await builder
      .orderBy('createdAt', 'desc')
      .skip((page - 1) * pageSize)
      .limit(pageSize + 1)
      .get(), pageSize + 1).map(parseStoreFeedbackDocument);
    return {
      items: values.slice(0, pageSize).map((value) => {
        const feedback = toStoreFeedback(value);
        return {
          id: feedback.id,
          storeId: feedback.storeId,
          storeName: feedback.storeName,
          type: feedback.type,
          description: feedback.description,
          imagePaths: feedback.imagePaths,
          status: feedback.status,
          createdAt: feedback.createdAt,
          ...(feedback.handledAt === undefined ? {} : { handledAt: feedback.handledAt }),
          ...(feedback.handleNote === undefined ? {} : { handleNote: feedback.handleNote })
        };
      }),
      page,
      pageSize,
      hasMore: values.length > pageSize
    };
  } catch {
    throw unavailable();
  }
}

async function reviewFeedback(
  database: Pick<AdminDatabase, 'collection'>,
  id: string,
  status: 'resolved' | 'rejected',
  handleNote: string | undefined,
  adminId: string,
  now: number
): Promise<void> {
  try {
    const current = readDocument(await database.collection('store_feedback').doc(id).get());
    if (current === null) throw new CloudFunctionError('NOT_FOUND', '没有找到对应反馈');
    const parsed = parseStoreFeedbackDocument(current);
    if (parsed._id !== id) throw unavailable();
    if (parsed.status !== 'pending') throw new CloudFunctionError('CONFLICT', '该反馈已处理');
    const next: StoredStoreFeedbackDocument = {
      ...parsed,
      status,
      handledAt: now,
      updatedAt: now,
      handledByAdminId: adminId,
      ...(handleNote === undefined ? {} : { handleNote })
    };
    await writeDocument(database, 'store_feedback', id, next as unknown as Record<string, unknown>);
  } catch (error) {
    if (error instanceof CloudFunctionError) throw error;
    throw unavailable();
  }
}

function safeReadDocuments(value: unknown): unknown[] {
  try {
    return readDocuments(value, 1000);
  } catch {
    return [];
  }
}

function rawStringField(raw: Record<string, unknown>, key: string): string {
  const value = raw[key];
  return typeof value === 'string' ? value : '';
}

function rawDocumentId(raw: Record<string, unknown>): string {
  const value = raw.id ?? raw._id;
  return typeof value === 'string' ? value : '';
}

async function loadRawCollectionDocs(
  database: Pick<AdminDatabase, 'collection'>,
  name: 'bloggers' | 'visit_videos' | 'stores'
): Promise<Array<Record<string, unknown>>> {
  try {
    const result = await database.collection(name).limit(1000).get();
    return safeReadDocuments(result).filter((raw): raw is Record<string, unknown> => {
      return typeof raw === 'object' && raw !== null;
    });
  } catch {
    // 单个集合读取失败不影响其他集合与图片列表
    return [];
  }
}

/** 图片存储根目录标记（storage.ts 上传/列举共用） */
const IMAGE_STORAGE_MARKER = '/eat-what/';

interface ParsedImageKey {
  fileId: string;
  directory: string;
  baseName: string;
}

async function findImageReferences(
  database: Pick<AdminDatabase, 'collection'>,
  fileIds: string[]
): Promise<ImageReferenceMap> {
  const map: ImageReferenceMap = {};
  fileIds.forEach((fileId) => {
    map[fileId] = { bloggers: [], videos: [], stores: [] };
  });
  if (fileIds.length === 0) return map;

  const parsedKeys: ParsedImageKey[] = [];
  for (const fileId of fileIds) {
    const markerIndex = fileId.indexOf(IMAGE_STORAGE_MARKER);
    if (markerIndex < 0) continue;
    const relativePath = fileId.slice(markerIndex + IMAGE_STORAGE_MARKER.length);
    const slashIndex = relativePath.indexOf('/');
    if (slashIndex <= 0) continue;
    const directory = relativePath.slice(0, slashIndex);
    const fullName = relativePath.slice(slashIndex + 1);
    const dotIndex = fullName.lastIndexOf('.');
    parsedKeys.push({
      fileId,
      directory,
      baseName: dotIndex > 0 ? fullName.slice(0, dotIndex) : fullName
    });
  }

  const [bloggerDocs, videoDocs, storeDocs] = await Promise.all([
    loadRawCollectionDocs(database, 'bloggers'),
    loadRawCollectionDocs(database, 'visit_videos'),
    loadRawCollectionDocs(database, 'stores')
  ]);

  for (const key of parsedKeys) {
    const entry = map[key.fileId];
    const bloggerSeen = new Set<string>();
    for (const raw of bloggerDocs) {
      const uid = rawStringField(raw, 'platformAccountId');
      const matched = rawStringField(raw, 'avatarPath') === key.fileId
        || (key.directory === 'bloggers' && uid !== '' && key.baseName === `blogger-bilibili-${uid}`);
      if (!matched) continue;
      const id = rawDocumentId(raw);
      if (id === '' || bloggerSeen.has(id)) continue;
      bloggerSeen.add(id);
      entry.bloggers.push({ id, name: rawStringField(raw, 'name') });
    }
    const videoSeen = new Set<string>();
    for (const raw of videoDocs) {
      const bvid = rawStringField(raw, 'bvid');
      const matched = rawStringField(raw, 'coverPath') === key.fileId
        || (key.directory === 'videos' && bvid !== '' && key.baseName === `video-bilibili-${bvid}`);
      if (!matched) continue;
      const id = rawDocumentId(raw);
      if (id === '' || videoSeen.has(id)) continue;
      videoSeen.add(id);
      entry.videos.push({ id, bvid, title: rawStringField(raw, 'title') });
    }
    const storeSeen = new Set<string>();
    for (const raw of storeDocs) {
      if (rawStringField(raw, 'imagePath') !== key.fileId) continue;
      const id = rawDocumentId(raw);
      if (id === '' || storeSeen.has(id)) continue;
      storeSeen.add(id);
      entry.stores.push({ id, name: rawStringField(raw, 'name') });
    }
  }
  return map;
}

async function findVisitVideoByBloggerId(
  database: Pick<AdminDatabase, 'collection'>,
  bloggerId: string
): Promise<VisitVideo | null> {
  return executeRead(
    () => database.collection('visit_videos').where({ bloggerId }).limit(1).get(),
    (result) => {
      const documents = readDocuments(result, 1);
      if (documents.length === 0) return null;
      return toVisitVideo(parseVisitVideoDocument(documents[0]));
    }
  );
}

async function findVisitVideoReferencingStore(
  database: Pick<AdminDatabase, 'collection' | 'command'>,
  storeId: string
): Promise<VisitVideo | null> {
  return executeRead(
    () => database.collection('visit_videos')
      .where({ storeIds: database.command.all([storeId]) })
      .limit(1)
      .get(),
    (result) => {
      const documents = readDocuments(result, 1);
      if (documents.length === 0) return null;
      return toVisitVideo(parseVisitVideoDocument(documents[0]));
    }
  );
}

async function getAudit(
  database: Pick<AdminDatabase, 'collection'>,
  id: string
): Promise<StoredAuditDocument | null> {
  return executeRead(
    () => database.collection('audit_logs').doc(id).get(),
    (result) => {
      const value = readDocument(result);
      if (value === null) return null;
      const document = parseAuditDocument(value);
      if (document._id !== id) throw unavailable();
      return document;
    }
  );
}

async function getAdmin(
  database: Pick<AdminDatabase, 'collection'>,
  id: string
): Promise<StoredAdminDocument | null> {
  return executeRead(
    () => database.collection('admins').doc(id).get(),
    (result) => {
      const value = readDocument(result);
      if (value === null) return null;
      const document = parseAdminDocument(value);
      if (document._id !== id) throw unavailable();
      return document;
    }
  );
}

async function findBloggerByPlatformAccountId(
  database: Pick<AdminDatabase, 'collection'>,
  platformAccountId: string
): Promise<Blogger | null> {
  return executeRead(
    () => database.collection('bloggers').where({ platformAccountId }).limit(1).get(),
    (result) => {
      const documents = readDocuments(result, 1);
      if (documents.length === 0) return null;
      return toBlogger(parseBloggerDocument(documents[0]));
    }
  );
}

async function findStoreByNameAndCity(
  database: Pick<AdminDatabase, 'collection'>,
  name: string,
  cityName: string
): Promise<Store | null> {
  return executeRead(
    () => database.collection('stores').where({ name, cityName }).limit(1).get(),
    (result) => {
      const documents = readDocuments(result, 1);
      if (documents.length === 0) return null;
      return toStore(parseStoreDocument(documents[0]));
    }
  );
}

async function findVisitVideoByBvid(
  database: Pick<AdminDatabase, 'collection'>,
  bvid: string
): Promise<VisitVideo | null> {
  return executeRead(
    () => database.collection('visit_videos').where({ bvid }).limit(1).get(),
    (result) => {
      const documents = readDocuments(result, 1);
      if (documents.length === 0) return null;
      return toVisitVideo(parseVisitVideoDocument(documents[0]));
    }
  );
}

async function writeDocument(
  database: Pick<AdminDatabase, 'collection'>,
  collection: string,
  id: string,
  value: Record<string, unknown>
): Promise<void> {
  const result = await database.collection(collection).doc(id).set({ data: withoutId(value) });
  if (!isSetResult(result, id)) throw unavailable();
}

async function removeDocument(
  database: Pick<AdminDatabase, 'collection'>,
  collection: string,
  id: string
): Promise<void> {
  const result = await database.collection(collection).doc(id).remove();
  if (!isRemoveResult(result)) throw unavailable();
}

function listQuery(
  database: AdminDatabase,
  collection: 'stores' | 'bloggers' | 'visit_videos',
  query: AdminCatalogQuery
): AdminQuery {
  let builder = database.collection(collection);
  if (query.status !== undefined) builder = builder.where({ status: query.status });
  return builder
    .orderBy('updatedAt', 'desc')
    .skip(((query.page ?? 1) - 1) * (query.pageSize ?? 20))
    .limit((query.pageSize ?? 20) + 1);
}

async function listVisitVideos(
  database: AdminDatabase,
  query: AdminCatalogQuery
): Promise<AdminVisitVideoPage> {
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 20;
  try {
    const values = readDocuments(
      await listQuery(database, 'visit_videos', query).get(),
      pageSize + 1
    ).map((value) => toVisitVideo(parseVisitVideoDocument(value)));
    return {
      items: values.slice(0, pageSize).map((value) => ({
        id: value.id,
        bvid: value.bvid,
        status: value.status,
        revision: value.revision,
        updatedAt: value.updatedAt
      })),
      page,
      pageSize,
      hasMore: values.length > pageSize
    };
  } catch {
    throw unavailable();
  }
}

async function listCatalog(
  database: AdminDatabase,
  collection: 'stores' | 'bloggers',
  query: AdminCatalogQuery
): Promise<AdminCatalogPage> {
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 20;
  try {
    const documents = readDocuments(await listQuery(database, collection, query).get(), pageSize + 1);
    const values = collection === 'stores'
      ? documents.map((value) => toStore(parseStoreDocument(value)))
      : documents.map((value) => toBlogger(parseBloggerDocument(value)));
    return {
      items: values.slice(0, pageSize).map((value) => ({
        id: value.id,
        name: value.name,
        status: value.status,
        revision: value.revision,
        updatedAt: value.updatedAt
      })),
      page,
      pageSize,
      hasMore: values.length > pageSize
    };
  } catch {
    throw unavailable();
  }
}

async function countStatus(
  database: AdminDatabase,
  collection: 'stores' | 'bloggers',
  status: CatalogStatus
): Promise<number> {
  try {
    return readCount(await database.collection(collection).where({ status }).count());
  } catch {
    throw unavailable();
  }
}

function transactionAdapter(database: Pick<AdminDatabase, 'collection' | 'command'>): AdminTransaction {
  return {
    getStore: (id) => getStore(database, id),
    getBlogger: (id) => getBlogger(database, id),
    getVisitVideo: (id) => getVisitVideo(database, id),
    findVisitVideoByBloggerId: (bloggerId) => findVisitVideoByBloggerId(database, bloggerId),
    findVisitVideoReferencingStore: (storeId) => findVisitVideoReferencingStore(database, storeId),
    findImageReferences: (fileIds) => findImageReferences(database, fileIds),
    findImageByAssociation: (associationType, associationId) => findImageByAssociation(database, associationType, associationId),
    getImage: (id) => getImage(database, id),
    putImage: (value) => putImage(database, value),
    removeImage: (id) => removeImage(database, id),
    async putStore(value) {
      let document: StoredStoreDocument;
      try {
        document = parseStoreDocument(value);
      } catch {
        throw unavailable();
      }
      await writeDocument(database, 'stores', document._id, document as unknown as Record<string, unknown>);
    },
    async putBlogger(value) {
      let document: StoredBloggerDocument;
      try {
        document = parseBloggerDocument(value);
      } catch {
        throw unavailable();
      }
      await writeDocument(database, 'bloggers', document._id, document as unknown as Record<string, unknown>);
    },
    async putVisitVideo(value) {
      let document: StoredVisitVideoDocument;
      try {
        document = parseVisitVideoDocument(value);
      } catch {
        throw unavailable();
      }
      await writeDocument(
        database,
        'visit_videos',
        document._id,
        document as unknown as Record<string, unknown>
      );
    },
    removeStore: (id) => removeDocument(database, 'stores', id),
    removeBlogger: (id) => removeDocument(database, 'bloggers', id),
    removeVisitVideo: (id) => removeDocument(database, 'visit_videos', id),
    getAdmin: (id) => getAdmin(database, id),
    async countEnabledSuperAdmins() {
      try {
        return readCount(await database.collection('admins')
          .where({ role: 'super_admin', status: 'enabled' })
          .count());
      } catch {
        throw unavailable();
      }
    },
    async putAdmin(value) {
      let document: StoredAdminDocument;
      try {
        document = parseAdminDocument(value);
      } catch {
        throw unavailable();
      }
      await writeDocument(database, 'admins', document._id, document as unknown as Record<string, unknown>);
    },
    getAudit: (id) => getAudit(database, id),
    async putAudit(value) {
      let document: StoredAuditDocument;
      try {
        document = parseAuditDocument(value);
      } catch {
        throw unavailable();
      }
      await writeDocument(database, 'audit_logs', document._id, document as unknown as Record<string, unknown>);
    }
  };
}

function namespaceDatabase(database: AdminDatabase, namespace: CollectionNamespace): AdminDatabase {
  const collection = (name: string): AdminQuery => database.collection(
    namespace.collection(name as LogicalCollectionName)
  );
  return {
    collection,
    command: database.command,
    runTransaction: (work) => database.runTransaction((transaction) => work({
      collection: (name) => transaction.collection(namespace.collection(name as LogicalCollectionName))
    }))
  };
}

export function createAdminDataSource(
  database: AdminDatabase,
  namespace: CollectionNamespace = createCollectionNamespace('production')
): AdminDataSource {
  const scopedDatabase = namespaceDatabase(database, namespace);
  return {
    getAdmin: (id) => getAdmin(scopedDatabase, id),

    async getEnvironmentKind() {
      try {
        const value = readDocument(await scopedDatabase.collection('system_meta').doc('environment').get());
        if (value === null) return null;
        return parseSystemEnvironmentMeta(value).kind;
      } catch {
        throw unavailable();
      }
    },

    async getDashboard() {
      const [storeDraft, storePublished, storeOffline, bloggerDraft, bloggerPublished, bloggerOffline] = await Promise.all([
        countStatus(scopedDatabase, 'stores', 'draft'),
        countStatus(scopedDatabase, 'stores', 'published'),
        countStatus(scopedDatabase, 'stores', 'offline'),
        countStatus(scopedDatabase, 'bloggers', 'draft'),
        countStatus(scopedDatabase, 'bloggers', 'published'),
        countStatus(scopedDatabase, 'bloggers', 'offline')
      ]);
      return {
        storeCounts: { draft: storeDraft, published: storePublished, offline: storeOffline },
        bloggerCounts: { draft: bloggerDraft, published: bloggerPublished, offline: bloggerOffline }
      };
    },

    listStores: (query) => listCatalog(scopedDatabase, 'stores', query),
    listBloggers: (query) => listCatalog(scopedDatabase, 'bloggers', query),
    listVisitVideos: (query) => listVisitVideos(scopedDatabase, query),
    getStore: (id) => getStore(scopedDatabase, id),
    getBlogger: (id) => getBlogger(scopedDatabase, id),
    getVisitVideo: (id) => getVisitVideo(scopedDatabase, id),
    getImage: (id) => getImage(scopedDatabase, id),
    listImages: (query) => listImages(scopedDatabase, query),
    findBloggerByPlatformAccountId: (platformAccountId) =>
      findBloggerByPlatformAccountId(scopedDatabase, platformAccountId),
    findStoreByNameAndCity: (name, cityName) => findStoreByNameAndCity(scopedDatabase, name, cityName),
    findVisitVideoByBvid: (bvid) => findVisitVideoByBvid(scopedDatabase, bvid),
    findVisitVideoByBloggerId: (bloggerId) => findVisitVideoByBloggerId(scopedDatabase, bloggerId),
    findVisitVideoReferencingStore: (storeId) =>
      findVisitVideoReferencingStore(scopedDatabase, storeId),
    findImageReferences: (fileIds) => findImageReferences(scopedDatabase, fileIds),

    listFeedback: (query) => listFeedback(scopedDatabase, query),
    reviewFeedback: (id, status, handleNote, adminId, now) =>
      reviewFeedback(scopedDatabase, id, status, handleNote, adminId, now),

    async listAuditLogs(query) {
      const page = query.page ?? 1;
      const pageSize = query.pageSize ?? 20;
      try {
        let builder = scopedDatabase.collection('audit_logs');
        const condition: Record<string, unknown> = {};
        if (query.targetType !== undefined) condition.targetType = query.targetType;
        if (query.targetId !== undefined) condition.targetId = query.targetId;
        if (Object.keys(condition).length > 0) builder = builder.where(condition);
        const values = readDocuments(await builder
          .orderBy('createdAt', 'desc')
          .skip((page - 1) * pageSize)
          .limit(pageSize + 1)
          .get(), pageSize + 1).map(parseAuditDocument);
        return {
          items: values.slice(0, pageSize).map((value) => ({
            id: value._id,
            action: value.action,
            targetType: value.targetType,
            targetId: value.targetId,
            environmentKind: value.environmentKind,
            createdAt: value.createdAt
          })),
          page,
          pageSize,
          hasMore: values.length > pageSize
        };
      } catch {
        throw unavailable();
      }
    },

    async listAdmins(query) {
      const page = query.page ?? 1;
      const pageSize = query.pageSize ?? 20;
      try {
        let builder = scopedDatabase.collection('admins');
        const condition: Record<string, unknown> = {};
        if (query.role !== undefined) condition.role = query.role;
        if (query.status !== undefined) condition.status = query.status;
        if (Object.keys(condition).length > 0) builder = builder.where(condition);
        const values = readDocuments(await builder
          .orderBy('updatedAt', 'desc')
          .skip((page - 1) * pageSize)
          .limit(pageSize + 1)
          .get(), pageSize + 1).map(parseAdminDocument);
        return {
          items: values.slice(0, pageSize).map((value) => ({
            id: value._id,
            identityKind: value.identity?.kind ?? null,
            role: value.role,
            status: value.status,
            createdAt: value.createdAt,
            updatedAt: value.updatedAt
          })),
          page,
          pageSize,
          hasMore: values.length > pageSize
        };
      } catch {
        throw unavailable();
      }
    },

    async transaction(work) {
      try {
        return await scopedDatabase.runTransaction((transaction) => {
          // 事务对象提供 collection；command 取自外层数据库（wx-server-sdk 事务不暴露 command）
          const txDatabase: Pick<AdminDatabase, 'collection' | 'command'> = {
            collection: transaction.collection,
            command: scopedDatabase.command
          };
          return work(transactionAdapter(txDatabase));
        });
      } catch (error) {
        if (error instanceof CloudFunctionError) throw error;
        throw unavailable();
      }
    }
  };
}

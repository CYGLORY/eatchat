import type {
  AdminAuditQuery,
  AdminBloggerDraft,
  AdminCatalogQuery,
  AdminFeedbackQuery,
  AdminListQuery,
  AdminRole,
  AdminStatus,
  AdminStoreDraft,
  AdminVisitVideoDraft
} from '../../shared/admin-types';
import type { CatalogStatus } from '../../../miniprogram/models/catalog';
import type { AuditAction } from '../../shared/audit-documents';
import { type ImageDraft } from '../../shared/image-documents';
import { CloudFunctionError } from '../../shared/errors';
import {
  allowedValue,
  asRecord,
  exactBoolean,
  requiredAction,
  requiredId,
  requiredInteger,
  requiredNumber,
  requiredStringArray,
  requiredText
} from '../../shared/validation';

export const ADMIN_ACTIONS = [
  'getCapabilities',
  'getDashboard',
  'listStores',
  'getStore',
  'listBloggers',
  'getBlogger',
  'listVisitVideos',
  'getVisitVideo',
  'saveStore',
  'saveBlogger',
  'saveVisitVideo',
  'setStoreStatus',
  'setBloggerStatus',
  'setVisitVideoStatus',
  'deleteStore',
  'deleteBlogger',
  'deleteVisitVideo',
  'listAuditLogs',
  'geocodeAddress',
  'listCloudImages',
  'createAdmin',
  'listAdmins',
  'updateAdmin',
  'resetAdminPassword',
  'resolveImport',
  'fetchBilibili',
  'uploadImage',
  'findBloggerByPlatformAccountId',
  'findVisitVideoByBvid',
  'findStoreByNameAndCity',
  'getImage',
  'listImages',
  'saveImage',
  'deleteImage',
  'deleteCloudImage',
  'findImageReferences',
  'listFeedback',
  'reviewFeedback'
] as const;

export type AdminAction = typeof ADMIN_ACTIONS[number];

interface BaseWriteRequest {
  action: AuditAction;
  operationId: string;
  expectedRevision: number;
  confirmedProduction: boolean;
}

export interface SaveStoreRequest extends BaseWriteRequest {
  action: 'saveStore';
  store: AdminStoreDraft;
}

export interface SaveBloggerRequest extends BaseWriteRequest {
  action: 'saveBlogger';
  blogger: AdminBloggerDraft;
}

export interface SaveVisitVideoRequest extends BaseWriteRequest {
  action: 'saveVisitVideo';
  video: AdminVisitVideoDraft;
}

export interface StatusRequest extends BaseWriteRequest {
  action: 'setStoreStatus' | 'setBloggerStatus' | 'setVisitVideoStatus';
  id: string;
  status: 'published' | 'offline';
}

export interface DeleteRequest extends BaseWriteRequest {
  action: 'deleteStore' | 'deleteBlogger' | 'deleteVisitVideo';
  id: string;
}

export interface GeocodeAddressRequest {
  action: 'geocodeAddress';
  keyword: string;
  city: string;
}

export interface ListCloudImagesRequest {
  action: 'listCloudImages';
  directory: 'stores' | 'bloggers' | 'videos';
}

export interface FetchBilibiliRequest {
  action: 'fetchBilibili';
  uid?: string;
  bvid?: string;
}

export interface UploadImageRequest {
  action: 'uploadImage';
  directory: 'stores' | 'bloggers' | 'videos';
  sourceUrl: string;
  base64Data?: string;
  fileName?: string;
}

export interface FindBloggerByPlatformAccountIdRequest {
  action: 'findBloggerByPlatformAccountId';
  platformAccountId: string;
}

export interface FindVisitVideoByBvidRequest {
  action: 'findVisitVideoByBvid';
  bvid: string;
}

export interface FindStoreByNameAndCityRequest {
  action: 'findStoreByNameAndCity';
  name: string;
  cityName: string;
}

export interface GetImageRequest {
  action: 'getImage';
  id: string;
}

export interface ListImagesRequest {
  action: 'listImages';
  page?: number;
  pageSize?: number;
  directory?: 'stores' | 'bloggers' | 'videos';
  associationType?: 'blogger' | 'video' | 'store' | null;
  status?: 'draft' | 'published' | 'offline';
}

export interface SaveImageRequest extends BaseWriteRequest {
  action: 'saveImage';
  image: ImageDraft;
}

export interface DeleteImageRequest extends BaseWriteRequest {
  action: 'deleteImage';
  id: string;
  /** 是否同时删除云端源文件；来源云端文件夹的图片仅解除管理时不传或传 false，避免误删源文件 */
  deleteFile?: boolean;
}

export interface DeleteCloudImageRequest {
  action: 'deleteCloudImage';
  operationId: string;
  expectedRevision: number;
  confirmedProduction: boolean;
  fileId: string;
}

export interface FindImageReferencesRequest {
  action: 'findImageReferences';
  fileIds: string[];
}

export interface ListFeedbackRequest {
  action: 'listFeedback';
  query: AdminFeedbackQuery;
}

export interface ReviewFeedbackRequest {
  action: 'reviewFeedback';
  id: string;
  status: 'resolved' | 'rejected';
  handleNote?: string;
  operationId: string;
  confirmedProduction: boolean;
}

export type AdminIdentity = { kind: 'web'; uid: string } | { kind: 'wx'; openId: string };

export interface CreateAdminRequest {
  action: 'createAdmin';
  identity: AdminIdentity;
  role: 'super_admin' | 'catalog_admin';
  status: 'enabled' | 'disabled';
  operationId: string;
  confirmedProduction: boolean;
  expectedRevision?: number;
}

export interface ListAdminsRequest {
  action: 'listAdmins';
  query: AdminListQuery;
}

export interface UpdateAdminRequest {
  action: 'updateAdmin';
  id: string;
  role: AdminRole;
  status: AdminStatus;
  operationId: string;
  confirmedProduction: boolean;
  expectedRevision?: number;
}

export interface ResetAdminPasswordRequest {
  action: 'resetAdminPassword';
  id: string;
  password: string;
  operationId: string;
  confirmedProduction: boolean;
  expectedRevision?: number;
}

export interface ResolveImportBloggerRow {
  rowIndex: number;
  platformAccountId: string;
  name: string;
}

export interface ResolveImportStoreRow {
  rowIndex: number;
  name: string;
  cityName: string;
}

export interface ResolveImportRequest {
  action: 'resolveImport';
  type: 'blogger' | 'store';
  rows: ResolveImportBloggerRow[] | ResolveImportStoreRow[];
}

export type AdminWriteRequest =
  | SaveStoreRequest
  | SaveBloggerRequest
  | SaveVisitVideoRequest
  | StatusRequest
  | DeleteRequest
  | CreateAdminRequest
  | UpdateAdminRequest
  | ResetAdminPasswordRequest
  | SaveImageRequest
  | DeleteImageRequest;

export type ParsedAdminRequest =
  | { action: 'getCapabilities' | 'getDashboard' }
  | { action: 'listStores' | 'listBloggers' | 'listVisitVideos'; query: AdminCatalogQuery }
  | { action: 'getStore' | 'getBlogger' | 'getVisitVideo'; id: string }
  | { action: 'getImage'; id: string }
  | { action: 'listImages'; page?: number; pageSize?: number; directory?: 'stores' | 'bloggers' | 'videos'; associationType?: 'blogger' | 'video' | 'store' | null; status?: 'draft' | 'published' | 'offline' }
  | { action: 'listAuditLogs'; query: AdminAuditQuery }
  | { action: 'listAdmins'; query: AdminListQuery }
  | GeocodeAddressRequest
  | ListCloudImagesRequest
  | CreateAdminRequest
  | UpdateAdminRequest
  | ResetAdminPasswordRequest
  | ResolveImportRequest
  | FetchBilibiliRequest
  | UploadImageRequest
  | FindBloggerByPlatformAccountIdRequest
  | FindVisitVideoByBvidRequest
  | FindStoreByNameAndCityRequest
  | DeleteCloudImageRequest
  | FindImageReferencesRequest
  | ListFeedbackRequest
  | ReviewFeedbackRequest
  | AdminWriteRequest;

function invalidArgument(message: string): never {
  throw new CloudFunctionError('INVALID_ARGUMENT', message);
}

function exactKeys(record: Record<string, unknown>, allowed: readonly string[], label: string): void {
  const allowedKeys = new Set(allowed);
  if (Object.keys(record).some((key) => !allowedKeys.has(key))) {
    invalidArgument(`${label}包含不允许的字段`);
  }
}

function exactRequestKeys(record: Record<string, unknown>, allowed: readonly string[]): void {
  // CloudBase may add this transport envelope; authorization always uses server context.
  exactKeys(record, [...allowed, 'tcbContext', 'userInfo'], '请求');
}

function requiredFieldText(
  record: Record<string, unknown>,
  field: string,
  maximumLength: number,
  allowEmpty = false
): string {
  if (!Object.prototype.hasOwnProperty.call(record, field) || typeof record[field] !== 'string') {
    return invalidArgument(`${field} 字段无效`);
  }
  const value = (record[field] as string).trim();
  if ((!allowEmpty && !value) || value.length > maximumLength) {
    return invalidArgument(`${field} 字段无效`);
  }
  return value;
}

function uniqueTextArray(
  value: unknown,
  maximumItems: number,
  maximumItemLength: number,
  label: string
): string[] {
  const items = requiredStringArray(value, maximumItems, maximumItemLength);
  if (new Set(items).size !== items.length) invalidArgument(`${label}不能包含重复项`);
  return items;
}

function relationIds(value: unknown): string[] {
  const items = requiredStringArray(value, 100, 100);
  items.forEach(requiredId);
  return [...new Set(items)];
}

function parseOptionalId(record: Record<string, unknown>): string | undefined {
  if (record.id === undefined) return undefined;
  return requiredId(record.id);
}

function optionalFieldText(record: Record<string, unknown>, field: string, maximumLength: number): string | undefined {
  if (!Object.prototype.hasOwnProperty.call(record, field)) return undefined;
  const value = record[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') invalidArgument('文本参数无效');
  const normalized = value.trim();
  if (normalized.length > maximumLength) invalidArgument('文本参数无效');
  return normalized || undefined;
}

function parseNullablePrice(value: unknown): number | null {
  if (value === null) return null;
  return requiredInteger(value, 0, Number.MAX_SAFE_INTEGER);
}

function parseStoreDraft(value: unknown): AdminStoreDraft {
  const record = asRecord(value, '门店');
  exactKeys(record, [
    'id', 'name', 'category', 'averagePriceCents', 'cityName', 'cityCode', 'address',
    'latitude', 'longitude', 'dataSource', 'imagePath', 'bloggerIds', 'tags', 'poiTags',
    'isLocalSpecialty', 'businessHours'
  ], '门店');
  if (!Object.prototype.hasOwnProperty.call(record, 'averagePriceCents')) {
    invalidArgument('averagePriceCents 字段无效');
  }
  return {
    id: parseOptionalId(record),
    name: requiredFieldText(record, 'name', 120),
    category: requiredFieldText(record, 'category', 60),
    averagePriceCents: parseNullablePrice(record.averagePriceCents),
    cityName: requiredFieldText(record, 'cityName', 60),
    ...(record.cityCode === undefined
      ? {}
      : { cityCode: requiredFieldText(record, 'cityCode', 20, true) }),
    address: requiredFieldText(record, 'address', 240),
    latitude: requiredNumber(record.latitude, -90, 90),
    longitude: requiredNumber(record.longitude, -180, 180),
    dataSource: requiredFieldText(record, 'dataSource', 100),
    imagePath: requiredFieldText(record, 'imagePath', 500),
    bloggerIds: relationIds(record.bloggerIds),
    tags: uniqueTextArray(record.tags, 20, 30, 'tags'),
    ...(record.poiTags === undefined
      ? {}
      : { poiTags: uniqueTextArray(record.poiTags, 20, 30, 'poiTags') }),
    isLocalSpecialty: exactBoolean(record.isLocalSpecialty),
    ...(record.businessHours === undefined
      ? {}
      : { businessHours: requiredFieldText(record, 'businessHours', 120, true) })
  };
}

function parseBloggerDraft(value: unknown): AdminBloggerDraft {
  const record = asRecord(value, '博主');
  exactKeys(record, [
    'id', 'name', 'bio', 'avatarPath', 'platform', 'platformAccountId', 'platformUrl',
    'followerCount', 'followerCountUpdatedAt', 'regions', 'storeIds', 'dataSource'
  ], '博主');
  if (record.platform !== 'bilibili') invalidArgument('platform 字段无效');
  const platformAccountId = requiredFieldText(record, 'platformAccountId', 32);
  if (!/^\d+$/.test(platformAccountId)) invalidArgument('platformAccountId 字段无效');
  const platformUrl = requiredFieldText(record, 'platformUrl', 500);
  if (platformUrl !== `https://space.bilibili.com/${platformAccountId}`) {
    invalidArgument('platformUrl 字段无效');
  }
  return {
    id: parseOptionalId(record),
    name: requiredFieldText(record, 'name', 120),
    bio: requiredFieldText(record, 'bio', 500, true),
    avatarPath: requiredFieldText(record, 'avatarPath', 500),
    platform: 'bilibili',
    platformAccountId,
    platformUrl,
    followerCount: requiredInteger(record.followerCount, 0, Number.MAX_SAFE_INTEGER),
    followerCountUpdatedAt: requiredInteger(record.followerCountUpdatedAt, 0, Number.MAX_SAFE_INTEGER),
    regions: uniqueTextArray(record.regions, 30, 60, 'regions'),
    storeIds: relationIds(record.storeIds),
    dataSource: typeof record.dataSource === 'string' && record.dataSource.trim()
      ? record.dataSource.trim().slice(0, 32)
      : 'manual-web'
  };
}

function parseVisitVideoDraft(value: unknown): AdminVisitVideoDraft {
  const record = asRecord(value, '探店视频');
  exactKeys(record, ['bvid', 'coverPath', 'title', 'viewCount', 'publishedAt', 'bloggerId', 'storeIds'], '探店视频');
  const bvid = requiredFieldText(record, 'bvid', 12);
  if (!/^BV[0-9A-Za-z]{10}$/.test(bvid)) invalidArgument('bvid 字段无效');
  const storeIds = uniqueTextArray(record.storeIds, 100, 100, 'storeIds');
  storeIds.forEach(requiredId);
  if (storeIds.length === 0) invalidArgument('storeIds 不能为空');
  const metadata = parseOptionalVisitVideoMetadata(record);
  return {
    bvid,
    coverPath: requiredFieldText(record, 'coverPath', 500),
    ...metadata,
    bloggerId: requiredId(record.bloggerId),
    storeIds
  };
}

function parseOptionalVisitVideoMetadata(
  record: Record<string, unknown>
): Pick<AdminVisitVideoDraft, 'title' | 'viewCount' | 'publishedAt'> {
  const fieldNames = ['title', 'viewCount', 'publishedAt'] as const;
  const presentCount = fieldNames.filter((field) => record[field] !== undefined).length;
  if (presentCount === 0) return { title: undefined, viewCount: undefined, publishedAt: undefined };
  if (presentCount !== fieldNames.length) invalidArgument('title、viewCount、publishedAt 必须同时提供');
  const title = requiredFieldText(record, 'title', 200);
  const viewCount = requiredInteger(record.viewCount, 0, Number.MAX_SAFE_INTEGER);
  const publishedAt = requiredInteger(record.publishedAt, 0, Number.MAX_SAFE_INTEGER);
  return { title, viewCount, publishedAt };
}

function parsePage(value: unknown): number {
  if (value === undefined) return 1;
  return requiredInteger(value, 1, Number.MAX_SAFE_INTEGER);
}

function parsePageSize(value: unknown): number {
  if (value === undefined) return 20;
  return requiredInteger(value, 1, 50);
}

function parseCatalogStatus(value: unknown): CatalogStatus {
  return allowedValue(value, ['draft', 'published', 'offline'] as const);
}

function parseCatalogQuery(value: unknown): AdminCatalogQuery {
  if (value === undefined) return { page: 1, pageSize: 20 };
  const record = asRecord(value, '查询');
  exactKeys(record, ['page', 'pageSize', 'status'], '查询');
  return {
    page: parsePage(record.page),
    pageSize: parsePageSize(record.pageSize),
    ...(record.status === undefined ? {} : { status: parseCatalogStatus(record.status) })
  };
}

function parseFeedbackQuery(value: unknown): AdminFeedbackQuery {
  if (value === undefined) return { page: 1, pageSize: 20 };
  const record = asRecord(value, '反馈查询');
  exactKeys(record, ['page', 'pageSize', 'status', 'storeId'], '反馈查询');
  return {
    page: parsePage(record.page),
    pageSize: parsePageSize(record.pageSize),
    ...(record.status === undefined
      ? {}
      : { status: allowedValue(record.status, ['pending', 'resolved', 'rejected'] as const) }),
    ...(record.storeId === undefined ? {} : { storeId: requiredId(record.storeId) })
  };
}

function parseAuditQuery(value: unknown): AdminAuditQuery {
  if (value === undefined) return { page: 1, pageSize: 20 };
  const record = asRecord(value, '审计查询');
  exactKeys(record, ['page', 'pageSize', 'targetType', 'targetId'], '审计查询');
  const targetType = record.targetType === undefined
    ? undefined
    : allowedValue(record.targetType, ['store', 'blogger', 'visit_video', 'admin'] as const);
  const targetId = record.targetId === undefined ? undefined : requiredId(record.targetId);
  return {
    page: parsePage(record.page),
    pageSize: parsePageSize(record.pageSize),
    ...(targetType === undefined ? {} : { targetType }),
    ...(targetId === undefined ? {} : { targetId })
  };
}

function parseWriteBase(record: Record<string, unknown>): Pick<
BaseWriteRequest,
'operationId' | 'expectedRevision' | 'confirmedProduction'
> {
  return {
    operationId: requiredText(record.operationId, 100, '操作标识无效'),
    expectedRevision: requiredInteger(record.expectedRevision, 0, Number.MAX_SAFE_INTEGER),
    confirmedProduction: exactBoolean(record.confirmedProduction)
  };
}

function optionalInteger(value: unknown, minimum: number, maximum: number): number | undefined {
  if (value === undefined || value === null) return undefined;
  return requiredInteger(value, minimum, maximum);
}

function parseImageDirectory(value: unknown): 'stores' | 'bloggers' | 'videos' {
  if (value !== 'stores' && value !== 'bloggers' && value !== 'videos') {
    return invalidArgument('directory 字段无效');
  }
  return value;
}

function parseImageAssociationType(value: unknown): 'blogger' | 'video' | 'store' | null {
  if (value === null) return null;
  if (value !== 'blogger' && value !== 'video' && value !== 'store') {
    return invalidArgument('associationType 字段无效');
  }
  return value;
}

function parseImageStatus(value: unknown): 'draft' | 'published' | 'offline' {
  return allowedValue(value, ['draft', 'published', 'offline'] as const);
}

function parseImageDraft(value: unknown): ImageDraft {
  const record = asRecord(value, '图片');
  exactKeys(record, ['id', 'fileId', 'directory', 'title', 'associationType', 'associationId', 'status'], '图片');
  const associationType = parseImageAssociationType(record.associationType);
  const associationId = record.associationId === null || record.associationId === undefined
    ? null
    : requiredId(record.associationId);
  if (associationType !== null && associationId === null) {
    invalidArgument('关联主体时 associationId 不能为空');
  }
  if (associationType === null && associationId !== null) {
    invalidArgument('未关联主体时 associationId 必须为空');
  }
  return {
    id: parseOptionalId(record),
    fileId: requiredFieldText(record, 'fileId', 500),
    directory: parseImageDirectory(record.directory),
    title: requiredFieldText(record, 'title', 200),
    associationType,
    associationId,
    status: parseImageStatus(record.status)
  };
}

function parseAdminIdentity(value: unknown): AdminIdentity {
  const record = asRecord(value, '管理员身份');
  exactKeys(record, ['kind', 'uid', 'openId'], '管理员身份');
  const kind = record.kind;
  if (kind === 'web') {
    if (record.openId !== undefined) invalidArgument('管理员身份包含不允许的字段');
    return { kind: 'web', uid: requiredFieldText(record, 'uid', 100) };
  }
  if (kind === 'wx') {
    if (record.uid !== undefined) invalidArgument('管理员身份包含不允许的字段');
    return { kind: 'wx', openId: requiredFieldText(record, 'openId', 128) };
  }
  return invalidArgument('管理员身份字段无效');
}

function parseCreateAdmin(record: Record<string, unknown>): CreateAdminRequest {
  exactRequestKeys(record, [
    'action', 'identity', 'role', 'status', 'operationId', 'confirmedProduction', 'expectedRevision'
  ]);
  if (record.expectedRevision !== undefined && record.expectedRevision !== 0) {
    invalidArgument('expectedRevision 字段无效');
  }
  return {
    action: 'createAdmin',
    identity: parseAdminIdentity(record.identity),
    role: allowedValue(record.role, ['super_admin', 'catalog_admin'] as const),
    status: allowedValue(record.status, ['enabled', 'disabled'] as const),
    operationId: requiredText(record.operationId, 100, '操作标识无效'),
    confirmedProduction: exactBoolean(record.confirmedProduction),
    ...(record.expectedRevision === undefined ? {} : { expectedRevision: 0 })
  };
}

function parseAdminListQuery(value: unknown): AdminListQuery {
  if (value === undefined) return { page: 1, pageSize: 20 };
  const record = asRecord(value, '管理员查询');
  exactKeys(record, ['page', 'pageSize', 'role', 'status'], '管理员查询');
  return {
    page: parsePage(record.page),
    pageSize: parsePageSize(record.pageSize),
    ...(record.role === undefined ? {} : { role: allowedValue(record.role, ['super_admin', 'catalog_admin'] as const) }),
    ...(record.status === undefined ? {} : { status: allowedValue(record.status, ['enabled', 'disabled'] as const) })
  };
}

function parseUpdateAdmin(record: Record<string, unknown>): UpdateAdminRequest {
  exactRequestKeys(record, [
    'action', 'id', 'role', 'status', 'operationId', 'confirmedProduction', 'expectedRevision'
  ]);
  if (record.expectedRevision !== undefined && record.expectedRevision !== 0) {
    invalidArgument('expectedRevision 字段无效');
  }
  return {
    action: 'updateAdmin',
    id: requiredId(record.id),
    role: allowedValue(record.role, ['super_admin', 'catalog_admin'] as const),
    status: allowedValue(record.status, ['enabled', 'disabled'] as const),
    operationId: requiredText(record.operationId, 100, '操作标识无效'),
    confirmedProduction: exactBoolean(record.confirmedProduction),
    ...(record.expectedRevision === undefined ? {} : { expectedRevision: 0 })
  };
}

function parseResetAdminPassword(record: Record<string, unknown>): ResetAdminPasswordRequest {
  exactRequestKeys(record, [
    'action', 'id', 'password', 'operationId', 'confirmedProduction', 'expectedRevision'
  ]);
  if (record.expectedRevision !== undefined && record.expectedRevision !== 0) {
    invalidArgument('expectedRevision 字段无效');
  }
  const password = record.password;
  if (typeof password !== 'string' || password.length < 8 || password.length > 32) {
    invalidArgument('password 字段无效');
  }
  return {
    action: 'resetAdminPassword',
    id: requiredId(record.id),
    password,
    operationId: requiredText(record.operationId, 100, '操作标识无效'),
    confirmedProduction: exactBoolean(record.confirmedProduction),
    ...(record.expectedRevision === undefined ? {} : { expectedRevision: 0 })
  };
}

function parseResolveImportBloggerRow(value: unknown): ResolveImportBloggerRow {
  const record = asRecord(value, '博主导入行');
  exactKeys(record, ['rowIndex', 'platformAccountId', 'name'], '博主导入行');
  const platformAccountId = requiredFieldText(record, 'platformAccountId', 32);
  if (!/^\d+$/.test(platformAccountId)) invalidArgument('platformAccountId 字段无效');
  return {
    rowIndex: requiredInteger(record.rowIndex, 0, Number.MAX_SAFE_INTEGER),
    platformAccountId,
    name: requiredFieldText(record, 'name', 120)
  };
}

function parseResolveImportStoreRow(value: unknown): ResolveImportStoreRow {
  const record = asRecord(value, '门店导入行');
  exactKeys(record, ['rowIndex', 'name', 'cityName'], '门店导入行');
  return {
    rowIndex: requiredInteger(record.rowIndex, 0, Number.MAX_SAFE_INTEGER),
    name: requiredFieldText(record, 'name', 120),
    cityName: requiredFieldText(record, 'cityName', 60)
  };
}

function parseResolveImport(record: Record<string, unknown>): ResolveImportRequest {
  exactRequestKeys(record, ['action', 'type', 'rows']);
  const type = allowedValue(record.type, ['blogger', 'store'] as const);
  if (!Array.isArray(record.rows) || record.rows.length === 0 || record.rows.length > 1000) {
    invalidArgument('rows 字段无效');
  }
  const rows = type === 'blogger'
    ? record.rows.map(parseResolveImportBloggerRow)
    : record.rows.map(parseResolveImportStoreRow);
  return { action: 'resolveImport', type, rows };
}

export function parseAdminRequest(event: unknown): ParsedAdminRequest {
  const record = asRecord(event);
  const rawAction = requiredAction(record.action);
  if (!ADMIN_ACTIONS.includes(rawAction as AdminAction)) {
    invalidArgument('不支持的管理员目录操作');
  }
  const action = rawAction as AdminAction;

  if (action === 'getCapabilities' || action === 'getDashboard') {
    exactRequestKeys(record, ['action']);
    return { action };
  }
  if (action === 'getStore' || action === 'getBlogger' || action === 'getVisitVideo') {
    exactRequestKeys(record, ['action', 'id']);
    return { action, id: requiredId(record.id) };
  }
  if (action === 'listStores' || action === 'listBloggers' || action === 'listVisitVideos') {
    exactRequestKeys(record, ['action', 'query']);
    return { action, query: parseCatalogQuery(record.query) };
  }
  if (action === 'listAuditLogs') {
    exactRequestKeys(record, ['action', 'query']);
    return { action, query: parseAuditQuery(record.query) };
  }
  if (action === 'geocodeAddress') {
    exactRequestKeys(record, ['action', 'keyword', 'city']);
    return {
      action,
      keyword: requiredFieldText(record, 'keyword', 120),
      city: requiredFieldText(record, 'city', 60, true)
    };
  }
  if (action === 'listCloudImages') {
    exactRequestKeys(record, ['action', 'directory']);
    const directory = requiredFieldText(record, 'directory', 20);
    if (directory !== 'stores' && directory !== 'bloggers' && directory !== 'videos') {
      invalidArgument('directory 字段无效');
    }
    return { action, directory };
  }
  if (action === 'saveStore') {
    exactRequestKeys(record, ['action', 'store', 'operationId', 'expectedRevision', 'confirmedProduction']);
    return { action, store: parseStoreDraft(record.store), ...parseWriteBase(record) };
  }
  if (action === 'saveBlogger') {
    exactRequestKeys(record, ['action', 'blogger', 'operationId', 'expectedRevision', 'confirmedProduction']);
    return { action, blogger: parseBloggerDraft(record.blogger), ...parseWriteBase(record) };
  }
  if (action === 'saveVisitVideo') {
    exactRequestKeys(record, ['action', 'video', 'operationId', 'expectedRevision', 'confirmedProduction']);
    return { action, video: parseVisitVideoDraft(record.video), ...parseWriteBase(record) };
  }
  if (action === 'createAdmin') {
    return parseCreateAdmin(record);
  }
  if (action === 'listAdmins') {
    exactRequestKeys(record, ['action', 'query']);
    return { action, query: parseAdminListQuery(record.query) };
  }
  if (action === 'updateAdmin') {
    return parseUpdateAdmin(record);
  }
  if (action === 'resetAdminPassword') {
    return parseResetAdminPassword(record);
  }
  if (action === 'resolveImport') {
    return parseResolveImport(record);
  }
  if (action === 'fetchBilibili') {
    exactRequestKeys(record, ['action', 'uid', 'bvid']);
    const uid = optionalFieldText(record, 'uid', 32);
    const bvid = optionalFieldText(record, 'bvid', 32);
    if (!uid && !bvid) invalidArgument('需提供 uid 或 bvid');
    if (uid && !/^\d+$/.test(uid)) invalidArgument('uid 字段无效');
    if (bvid && !/^BV[0-9A-Za-z]{10}$/.test(bvid)) invalidArgument('bvid 字段无效');
    return { action, uid, bvid };
  }
  if (action === 'uploadImage') {
    exactRequestKeys(record, ['action', 'directory', 'sourceUrl', 'base64Data', 'fileName']);
    const directory = requiredFieldText(record, 'directory', 20);
    if (directory !== 'stores' && directory !== 'bloggers' && directory !== 'videos') {
      invalidArgument('directory 字段无效');
    }
    const fileName = record.fileName === undefined ? undefined : requiredFieldText(record, 'fileName', 120);
    return {
      action,
      directory,
      sourceUrl: requiredFieldText(record, 'sourceUrl', 2000),
      base64Data: optionalFieldText(record, 'base64Data', 8_000_000),
      fileName
    };
  }
  if (action === 'findBloggerByPlatformAccountId') {
    exactRequestKeys(record, ['action', 'platformAccountId']);
    const platformAccountId = requiredFieldText(record, 'platformAccountId', 32);
    if (!/^\d+$/.test(platformAccountId)) invalidArgument('platformAccountId 字段无效');
    return { action, platformAccountId };
  }
  if (action === 'findVisitVideoByBvid') {
    exactRequestKeys(record, ['action', 'bvid']);
    const bvid = requiredFieldText(record, 'bvid', 12);
    if (!/^BV[0-9A-Za-z]{10}$/.test(bvid)) invalidArgument('bvid 字段无效');
    return { action, bvid };
  }
  if (action === 'findStoreByNameAndCity') {
    exactRequestKeys(record, ['action', 'name', 'cityName']);
    return {
      action,
      name: requiredFieldText(record, 'name', 120),
      cityName: requiredFieldText(record, 'cityName', 60)
    };
  }
  if (action === 'getImage') {
    exactRequestKeys(record, ['action', 'id']);
    return { action, id: requiredId(record.id) };
  }
  if (action === 'listImages') {
    exactRequestKeys(record, ['action', 'page', 'pageSize', 'directory', 'associationType', 'status']);
    return {
      action,
      page: optionalInteger(record.page, 1, 1000),
      pageSize: optionalInteger(record.pageSize, 1, 100),
      directory: record.directory === undefined ? undefined : parseImageDirectory(record.directory),
      associationType: record.associationType === undefined ? undefined : parseImageAssociationType(record.associationType),
      status: record.status === undefined ? undefined : parseImageStatus(record.status)
    };
  }
  if (action === 'saveImage') {
    exactRequestKeys(record, ['action', 'image', 'operationId', 'expectedRevision', 'confirmedProduction']);
    return { action, image: parseImageDraft(record.image), ...parseWriteBase(record) };
  }
  if (action === 'deleteImage') {
    exactRequestKeys(record, ['action', 'id', 'operationId', 'expectedRevision', 'confirmedProduction', 'deleteFile']);
    return {
      action,
      id: requiredId(record.id),
      ...parseWriteBase(record),
      deleteFile: record.deleteFile === undefined ? true : exactBoolean(record.deleteFile)
    };
  }
  if (action === 'deleteCloudImage') {
    exactRequestKeys(record, ['action', 'fileId', 'operationId', 'expectedRevision', 'confirmedProduction']);
    return {
      action,
      fileId: requiredFieldText(record, 'fileId', 500),
      ...parseWriteBase(record)
    };
  }
  if (action === 'findImageReferences') {
    exactRequestKeys(record, ['action', 'fileIds']);
    if (!Array.isArray(record.fileIds)) invalidArgument('fileIds 字段无效');
    if (record.fileIds.length > 200) invalidArgument('fileIds 数量过多');
    const fileIds = record.fileIds.map((value) => requiredFieldText({ f: value }, 'f', 500));
    return { action, fileIds };
  }
  if (action === 'listFeedback') {
    exactRequestKeys(record, ['action', 'query']);
    return { action, query: parseFeedbackQuery(record.query) };
  }
  if (action === 'reviewFeedback') {
    exactRequestKeys(record, ['action', 'id', 'status', 'handleNote', 'operationId', 'confirmedProduction']);
    return {
      action,
      id: requiredId(record.id),
      status: allowedValue(record.status, ['resolved', 'rejected'] as const),
      handleNote: optionalFieldText(record, 'handleNote', 300),
      operationId: requiredText(record.operationId, 100, '操作标识无效'),
      confirmedProduction: exactBoolean(record.confirmedProduction)
    };
  }
  if (action === 'deleteStore' || action === 'deleteBlogger' || action === 'deleteVisitVideo') {
    exactRequestKeys(record, ['action', 'id', 'operationId', 'expectedRevision', 'confirmedProduction']);
    return { action, id: requiredId(record.id), ...parseWriteBase(record) };
  }

  exactRequestKeys(record, ['action', 'id', 'status', 'operationId', 'expectedRevision', 'confirmedProduction']);
  return {
    action,
    id: requiredId(record.id),
    status: allowedValue(record.status, ['published', 'offline'] as const),
    ...parseWriteBase(record)
  };
}

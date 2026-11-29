import type { ErrorCode, EnvironmentKind, ImportType } from './catalog';
import type { Blogger, BloggerDraft, BloggerPage } from './blogger';
import type { GeocodeCandidate, Store, StoreDraft, StorePage } from './store';
import type { AuditPage, AuditQuery } from './audit';
import type { FeedbackQuery } from './feedback';
import type { VisitVideo, VisitVideoDraft, VisitVideoPage } from './visit-video';

/* ============ 环境能力 ============ */

export interface AdminCapabilities {
  environmentKind: EnvironmentKind;
  role: 'super_admin' | 'catalog_admin';
  canManageCatalog: boolean;
  canViewAudit: boolean;
  requiresProductionConfirmation: boolean;
}

export interface AdminDashboard {
  storeCounts: { draft: number; published: number; offline: number };
  bloggerCounts: { draft: number; published: number; offline: number };
}

/* ============ 管理员账号管理（对齐 miniprogram/models/admin.ts） ============ */

export type AdminRole = 'super_admin' | 'catalog_admin';
export type AdminStatus = 'enabled' | 'disabled';
export type AdminIdentityKind = 'web' | 'wx';

export type AdminIdentity =
  | { kind: 'web'; uid: string }
  | { kind: 'wx'; openId: string };

export interface AdminListQuery {
  page: number;
  pageSize: number;
  role?: AdminRole;
  status?: AdminStatus;
}

export interface AdminListItem {
  id: string;
  identityKind: AdminIdentityKind | null;
  role: AdminRole;
  status: AdminStatus;
  createdAt: number;
  updatedAt: number;
  canResetPassword: boolean;
  isSelf: boolean;
}

export interface AdminListPage {
  items: AdminListItem[];
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface CreateAdminInput {
  identity: AdminIdentity;
  role: AdminRole;
  status: AdminStatus;
  operationId: string;
  confirmedProduction: boolean;
}

export interface CreateAdminResult {
  admin: { id: string; role: AdminRole; status: AdminStatus };
}

export interface AdminUpdateInput {
  id: string;
  role: AdminRole;
  status: AdminStatus;
  operationId: string;
  confirmedProduction: boolean;
}

export interface AdminResetPasswordInput {
  id: string;
  password: string;
  operationId: string;
  confirmedProduction: boolean;
}

export interface AdminStateSummary {
  id: string;
  role: AdminRole;
  status: AdminStatus;
}

/** 云存储图片目录（对齐 openapi CloudImageDirectory + admin-catalog storage.ts） */
export type CloudImageDirectory = 'stores' | 'bloggers' | 'videos';

/* ============ 列表查询 ============ */

export interface CatalogQuery {
  page: number;
  pageSize: number;
  status?: 'draft' | 'published' | 'offline';
}

/* ============ 图片管理 ============ */

export type ImageDirectory = 'stores' | 'bloggers' | 'videos';
export type ImageAssociationType = 'blogger' | 'video' | 'store';
export type ImageStatus = 'draft' | 'published' | 'offline';

export interface Image {
  id: string;
  fileId: string;
  directory: ImageDirectory;
  title: string;
  associationType: ImageAssociationType | null;
  associationId: string | null;
  status: ImageStatus;
  revision: number;
  createdAt: number;
  updatedAt: number;
}

export interface ImageListItem {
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

export interface ImageQuery {
  page: number;
  pageSize: number;
  directory?: ImageDirectory;
  associationType?: ImageAssociationType | null;
  status?: ImageStatus;
}

export interface ImagePage {
  items: ImageListItem[];
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface ImageDraft {
  id?: string;
  fileId: string;
  directory: ImageDirectory;
  title: string;
  associationType: ImageAssociationType | null;
  associationId: string | null;
  status: ImageStatus;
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

/* ============ 写请求基座 ============ */

export interface BaseWriteRequest {
  action: string;
  operationId: string;
  confirmedProduction: boolean;
  expectedRevision: number;
}

/* ============ B站抓取结果（对齐 admin-catalog bilibili-fetch.ts） ============ */

export interface BilibiliVideoPayload {
  bvid: string;
  title: string;
  coverUrl: string;
  publishedAt: number;
  viewCount: number;
}

export interface BilibiliFetchResult {
  uid: string;
  name: string;
  avatarUrl: string;
  followerCount: number;
  platformUrl: string;
  latestVideo?: BilibiliVideoPayload;
}

/* ============ 请求判别（对齐 openapi AdminRequest） ============ */

export type AdminRequest =
  | { action: 'getCapabilities' }
  | { action: 'getDashboard' }
  | { action: 'listBloggers'; query: CatalogQuery }
  | { action: 'listStores'; query: CatalogQuery }
  | { action: 'listVisitVideos'; query: CatalogQuery }
  | { action: 'getBlogger'; id: string }
  | { action: 'getStore'; id: string }
  | { action: 'getVisitVideo'; id: string }
  | { action: 'listAuditLogs'; query: AuditQuery }
  | { action: 'listFeedback'; query: FeedbackQuery }
  | { action: 'reviewFeedback'; id: string; status: 'resolved' | 'rejected'; handleNote?: string; operationId: string; confirmedProduction: boolean }
  | { action: 'geocodeAddress'; keyword: string; city: string }
  | { action: 'listCloudImages'; directory: CloudImageDirectory }
  | { action: 'fetchBilibili'; uid?: string; bvid?: string }
  | { action: 'uploadImage'; directory: CloudImageDirectory; sourceUrl: string; base64Data?: string; fileName?: string }
  | { action: 'findBloggerByPlatformAccountId'; platformAccountId: string }
  | { action: 'findVisitVideoByBvid'; bvid: string }
  | { action: 'findStoreByNameAndCity'; name: string; cityName: string }
  | { action: 'saveBlogger' } & BaseWriteRequest & { blogger: BloggerDraft }
  | { action: 'saveStore' } & BaseWriteRequest & { store: StoreDraft }
  | { action: 'saveVisitVideo' } & BaseWriteRequest & { video: VisitVideoDraft }
  | { action: 'setBloggerStatus' } & BaseWriteRequest & { id: string; status: 'published' | 'offline' }
  | { action: 'setStoreStatus' } & BaseWriteRequest & { id: string; status: 'published' | 'offline' }
  | { action: 'setVisitVideoStatus' } & BaseWriteRequest & { id: string; status: 'published' | 'offline' }
  | { action: 'deleteBlogger' } & BaseWriteRequest & { id: string }
  | { action: 'deleteStore' } & BaseWriteRequest & { id: string }
  | { action: 'deleteVisitVideo' } & BaseWriteRequest & { id: string }
  | { action: 'getImage'; id: string }
  | { action: 'listImages'; page: number; pageSize: number; directory?: ImageDirectory; associationType?: ImageAssociationType | null; status?: ImageStatus }
  | { action: 'saveImage' } & BaseWriteRequest & { image: ImageDraft }
  | { action: 'deleteImage' } & BaseWriteRequest & { id: string; deleteFile?: boolean }
  | { action: 'deleteCloudImage' } & BaseWriteRequest & { fileId: string }
  | { action: 'findImageReferences'; fileIds: string[] }
  | { action: 'resolveImport'; type: ImportType; rows: ResolveImportRow[] }
  | { action: 'listAdmins'; query: AdminListQuery }
  | { action: 'createAdmin'; operationId: string; confirmedProduction: boolean; identity: AdminIdentity; role: AdminRole; status: AdminStatus }
  | { action: 'updateAdmin'; operationId: string; confirmedProduction: boolean; id: string; role: AdminRole; status: AdminStatus }
  | { action: 'resetAdminPassword'; operationId: string; confirmedProduction: boolean; id: string; password: string };

/* ============ 导入预检 ============ */

export type ResolveImportRow =
  | { rowIndex: number; platformAccountId: string; name: string }
  | { rowIndex: number; name: string; cityName: string };

export interface ResolveImportRowResult {
  rowIndex: number;
  exists: boolean;
  id?: string;
  revision?: number;
  name?: string;
  followerCount?: number;
  nameMatches?: boolean;
}

export interface ResolveImportResult {
  type: ImportType;
  results: ResolveImportRowResult[];
}

/* ============ 响应信封（对齐 openapi AdminResponse） ============ */

export interface AdminResponseData {
  capabilities?: AdminCapabilities;
  dashboard?: AdminDashboard;
  bloggerPage?: BloggerPage;
  storePage?: StorePage;
  visitVideoPage?: VisitVideoPage;
  blogger?: Blogger;
  store?: Store;
  visitVideo?: VisitVideo;
  auditPage?: AuditPage;
  geocode?: GeocodeCandidate[];
  cloudImages?: string[];
  resolveImport?: ResolveImportResult;
  bilibili?: BilibiliFetchResult;
  uploadedImage?: string;
  image?: Image;
  imagePage?: ImagePage;
}

export interface AdminResponse {
  ok: boolean;
  data: AdminResponseData;
  error: { code: ErrorCode; message: string } | null;
  requestId: string;
}

/* ============ 统一 API 错误 ============ */

export interface ApiErrorBody {
  code: ErrorCode;
  message: string;
  requestId?: string;
}

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly requestId?: string;

  constructor(body: ApiErrorBody) {
    super(body.message);
    this.name = 'ApiError';
    this.code = body.code;
    this.requestId = body.requestId;
  }
}

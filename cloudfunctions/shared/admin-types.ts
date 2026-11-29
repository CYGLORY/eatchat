import type { CatalogStatus } from '../../miniprogram/models/catalog';
import type { StoreFeedbackStatus, StoreFeedbackType } from '../../miniprogram/models/feedback';

export type AdminRole = 'super_admin' | 'catalog_admin';
export type AdminStatus = 'enabled' | 'disabled';
export type AdminIdentityKind = 'web' | 'wx';

export type AdminIdentity = { kind: 'web'; uid: string } | { kind: 'wx'; openId: string };

/** 管理员文档存储形态：web 保留 uid 用于密码重置；wx 不存储 openId（隐私）。 */
export type StoredAdminIdentity = { kind: 'web'; uid: string } | { kind: 'wx' };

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

export interface AdminStateSummary {
  id: string;
  role: AdminRole;
  status: AdminStatus;
}

export interface AdminListQuery {
  page?: number;
  pageSize?: number;
  role?: AdminRole;
  status?: AdminStatus;
}

/** 数据源返回的管理员列表记录（不含当前请求者的展示信息）。 */
export interface AdminListRecord {
  id: string;
  identityKind: AdminIdentityKind | null;
  role: AdminRole;
  status: AdminStatus;
  createdAt: number;
  updatedAt: number;
}

export interface AdminListItem extends AdminListRecord {
  canResetPassword: boolean;
  isSelf: boolean;
}

export interface AdminListPage {
  items: AdminListItem[];
  page: number;
  pageSize: number;
  hasMore: boolean;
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

export interface AdminCapabilities {
  environmentKind: 'test' | 'production';
  role: AdminRole;
  canManageCatalog: true;
  canViewAudit: true;
  requiresProductionConfirmation: boolean;
}

export interface AdminDashboard {
  storeCounts: Record<CatalogStatus, number>;
  bloggerCounts: Record<CatalogStatus, number>;
}

export interface AdminCatalogSummary {
  id: string;
  name: string;
  status: CatalogStatus;
  revision: number;
  updatedAt: number;
}

export interface AdminCatalogPage {
  items: AdminCatalogSummary[];
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface AdminCatalogQuery {
  page?: number;
  pageSize?: number;
  status?: CatalogStatus;
}

export interface AdminStoreDraft {
  id?: string;
  name: string;
  category: string;
  averagePriceCents: number | null;
  cityName: string;
  cityCode?: string;
  address: string;
  latitude: number;
  longitude: number;
  dataSource: string;
  imagePath: string;
  bloggerIds: string[];
  /** 平台编辑标签（人工填写） */
  tags: string[];
  /** POI 分类标签（一般来自百度地图自动补全，也可在后台手工增删） */
  poiTags?: string[];
  isLocalSpecialty: boolean;
  businessHours?: string;
}

export interface AdminBloggerDraft {
  id?: string;
  name: string;
  bio: string;
  avatarPath: string;
  platform: 'bilibili';
  platformAccountId: string;
  platformUrl: string;
  followerCount: number;
  followerCountUpdatedAt: number;
  regions: string[];
  storeIds: string[];
  dataSource?: string;
}

export interface AdminStoreInput {
  store: AdminStoreDraft;
  operationId: string;
  expectedRevision: number;
  confirmedProduction: boolean;
}

export interface AdminBloggerInput {
  blogger: AdminBloggerDraft;
  operationId: string;
  expectedRevision: number;
  confirmedProduction: boolean;
}

export interface AdminVisitVideoDraft {
  bvid: string;
  coverPath: string;
  title?: string;
  viewCount?: number;
  publishedAt?: number;
  bloggerId: string;
  storeIds: string[];
}

export interface AdminVisitVideoInput {
  video: AdminVisitVideoDraft;
  operationId: string;
  expectedRevision: number;
  confirmedProduction: boolean;
}

export interface AdminVisitVideoSummary {
  id: string;
  bvid: string;
  status: CatalogStatus;
  revision: number;
  updatedAt: number;
}

export interface AdminVisitVideoPage {
  items: AdminVisitVideoSummary[];
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface AdminStatusInput {
  id: string;
  status: 'published' | 'offline';
  operationId: string;
  expectedRevision: number;
  confirmedProduction: boolean;
}

export interface AdminDeleteInput {
  id: string;
  operationId: string;
  expectedRevision: number;
  confirmedProduction: boolean;
}

export interface AdminAuditQuery {
  page?: number;
  pageSize?: number;
  targetType?: 'store' | 'blogger' | 'visit_video' | 'admin' | 'image';
  targetId?: string;
}

export interface AdminAuditItem {
  id: string;
  action: string;
  targetType: 'store' | 'blogger' | 'visit_video' | 'admin' | 'image';
  targetId: string;
  environmentKind: 'test' | 'production';
  createdAt: number;
}

export interface AdminAuditPage {
  items: AdminAuditItem[];
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface GeocodeQuery {
  keyword: string;
  city: string;
}

export interface GeocodeCandidate {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
}

/** 后台门店反馈列表项（含门店名快照，便于快速识别）。 */
export interface AdminFeedbackItem {
  id: string;
  storeId: string;
  storeName: string;
  type: StoreFeedbackType;
  description: string;
  imagePaths: string[];
  status: StoreFeedbackStatus;
  createdAt: number;
  handledAt?: number;
  handleNote?: string;
}

export interface AdminFeedbackPage {
  items: AdminFeedbackItem[];
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface AdminFeedbackQuery {
  page?: number;
  pageSize?: number;
  status?: StoreFeedbackStatus;
  storeId?: string;
}

export interface AdminFeedbackReviewInput {
  id: string;
  status: Exclude<StoreFeedbackStatus, 'pending'>;
  handleNote?: string;
  operationId: string;
  confirmedProduction: boolean;
}

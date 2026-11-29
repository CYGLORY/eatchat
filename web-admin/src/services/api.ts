import { app } from './cloudbase';
import type {
  AdminCapabilities,
  AdminDashboard,
  AdminRequest,
  AdminResponse,
  ApiErrorBody,
  CatalogQuery,
  CloudImageDirectory,
  ResolveImportResult,
  ResolveImportRow
} from '../models/api';
import { ApiError } from '../models/api';
import type { BloggerDraft, Blogger, BloggerPage } from '../models/blogger';
import type { StoreDraft, Store, StorePage, GeocodeCandidate } from '../models/store';
import type { VisitVideo, VisitVideoDraft, VisitVideoPage } from '../models/visit-video';
import type { AuditPage, AuditQuery } from '../models/audit';
import type { FeedbackPage, FeedbackQuery } from '../models/feedback';
import type {
  AdminListPage,
  AdminListQuery,
  AdminResetPasswordInput,
  AdminStateSummary,
  AdminUpdateInput,
  BilibiliFetchResult,
  CreateAdminInput,
  CreateAdminResult,
  Image,
  ImageDraft,
  ImagePage,
  ImageQuery,
  ImageReferenceMap
} from '../models/api';

/** 错误码 → 用户友好提示（SPEC §5 错误码清单） */
const ERROR_HINT: Record<string, string> = {
  INVALID_ARGUMENT: '请求参数有误，请检查后重试',
  UNAUTHENTICATED: '登录已过期，请重新登录',
  FORBIDDEN: '没有执行该操作的权限',
  NOT_FOUND: '未找到对应内容，可能已被删除',
  CONFLICT: '数据已被他人修改，请重新加载后重试',
  UNAVAILABLE: '服务暂时不可用，请稍后重试',
  INTERNAL: '服务内部错误，请稍后重试'
};

function friendlyMessage(body: ApiErrorBody): string {
  // CONFLICT 可能是乐观锁（页面走重新加载 Modal）或删除时的引用阻止，后端消息更精确
  if (body.message && (body.code !== 'FORBIDDEN')) {
    return body.message;
  }
  return ERROR_HINT[body.code] ?? '请求失败，请稍后重试';
}

/** 生成一次性幂等键 */
export function createOperationId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}-${ts}-${rand}`;
}

interface CallFunctionResult {
  /** 成功时业务返回值在这里 */
  result: unknown;
  requestId: string;
  /**
   * 失败时错误码/信息在信封顶层（网关或安全规则层）。
   * 实测：安全规则拒绝时 SDK 会 **成功 resolve** 出
   * `{ requestId, code: 'EXCEED_AUTHORITY', message }`，没有 result 键。
   */
  code?: string;
  message?: string;
}

/**
 * 调用 admin-catalog 云函数（事件函数 RPC）
 * 返回信封内的业务 data；失败抛出 ApiError（含友好提示）
 */
export async function callAdmin<T>(request: AdminRequest): Promise<T> {
  let raw: CallFunctionResult;
  try {
    raw = (await app.callFunction({ name: 'admin-catalog', data: request })) as CallFunctionResult;
  } catch (err) {
    const body: ApiErrorBody = {
      code: 'UNAVAILABLE',
      message: err instanceof Error ? err.message : '云函数调用失败'
    };
    throw new ApiError(body);
  }

  // 网关层错误：错误码在信封顶层，此时没有业务信封。
  // ErrorCode 是对齐 openapi.yaml 的封闭联合，装不下网关码（如 EXCEED_AUTHORITY），
  // 所以归类为 UNAVAILABLE，并把真实网关码写进 message。
  if (typeof raw?.code === 'string' && raw.code !== '' && raw.result === undefined) {
    const message =
      raw.code === 'EXCEED_AUTHORITY'
        ? `云函数 admin-catalog 的调用权限未放开（${raw.code}），请在 CloudBase 控制台 → 云函数 → 权限控制设置 invoke 规则`
        : `云函数调用失败（${raw.code}）：${raw.message || '无详细信息'}`;
    throw new ApiError({ code: 'UNAVAILABLE', message, requestId: raw.requestId });
  }

  const envelope = raw?.result as AdminResponse | undefined;
  if (!envelope || typeof envelope.ok !== 'boolean') {
    throw new ApiError({ code: 'INTERNAL', message: '云函数返回异常' });
  }
  if (!envelope.ok) {
    const body: ApiErrorBody = {
      code: envelope.error?.code ?? 'INTERNAL',
      message: envelope.error?.message ?? '请求失败',
      requestId: envelope.requestId
    };
    throw new ApiError({ ...body, message: friendlyMessage(body) });
  }
  return envelope.data as unknown as T;
}

/* ============ 只读 action ============ */

export function getCapabilities(): Promise<AdminCapabilities> {
  return callAdmin<AdminCapabilities>({ action: 'getCapabilities' });
}

export function getDashboard(): Promise<AdminDashboard> {
  return callAdmin<AdminDashboard>({ action: 'getDashboard' });
}

export function listBloggers(query: CatalogQuery): Promise<BloggerPage> {
  return callAdmin<BloggerPage>({ action: 'listBloggers', query });
}

export function listStores(query: CatalogQuery): Promise<StorePage> {
  return callAdmin<StorePage>({ action: 'listStores', query });
}

export function listVideos(query: CatalogQuery): Promise<VisitVideoPage> {
  return callAdmin<VisitVideoPage>({ action: 'listVisitVideos', query });
}

export function getBlogger(id: string): Promise<Blogger> {
  return callAdmin<Blogger>({ action: 'getBlogger', id });
}

export function getStore(id: string): Promise<Store> {
  return callAdmin<Store>({ action: 'getStore', id });
}

export function getVideo(id: string): Promise<VisitVideo> {
  return callAdmin<VisitVideo>({ action: 'getVisitVideo', id });
}

export function listAuditLogs(query: AuditQuery): Promise<AuditPage> {
  return callAdmin<AuditPage>({ action: 'listAuditLogs', query });
}

/* ============ 门店反馈 ============ */

export function listFeedback(query: FeedbackQuery): Promise<FeedbackPage> {
  return callAdmin<FeedbackPage>({ action: 'listFeedback', query });
}

export function reviewFeedback(
  id: string,
  status: 'resolved' | 'rejected',
  handleNote?: string
): Promise<{ id: string; status: 'resolved' | 'rejected' }> {
  return callAdmin<{ id: string; status: 'resolved' | 'rejected' }>({
    action: 'reviewFeedback',
    id,
    status,
    ...(handleNote ? { handleNote } : {}),
    operationId: createOperationId('review-feedback'),
    confirmedProduction: true
  });
}

export function geocodeAddress(keyword: string, city: string): Promise<GeocodeCandidate[]> {
  return callAdmin<GeocodeCandidate[]>({ action: 'geocodeAddress', keyword, city });
}

/** 列出云存储指定目录下的图片（cloud:// 文件ID 数组，最多 60 张用于候选） */
export function listCloudImages(directory: CloudImageDirectory): Promise<string[]> {
  return callAdmin<string[]>({ action: 'listCloudImages', directory });
}

export function resolveImport(
  type: 'blogger' | 'store',
  rows: ResolveImportRow[]
): Promise<ResolveImportResult> {
  return callAdmin<ResolveImportResult>({ action: 'resolveImport', type, rows });
}

/** 按 UID 或 BVid 从 B站拉取博主/视频信息，用于表单自动填充 */
export function fetchBilibili(input: { uid?: string; bvid?: string }): Promise<BilibiliFetchResult> {
  return callAdmin<BilibiliFetchResult>({ action: 'fetchBilibili', ...input });
}

/** 按 platformAccountId 查找博主（查重用） */
export function findBloggerByPlatformAccountId(platformAccountId: string): Promise<Blogger | null> {
  return callAdmin<Blogger | null>({ action: 'findBloggerByPlatformAccountId', platformAccountId });
}

/** 按 bvid 查找视频（查重用） */
export function findVisitVideoByBvid(bvid: string): Promise<VisitVideo | null> {
  return callAdmin<VisitVideo | null>({ action: 'findVisitVideoByBvid', bvid });
}

/** 按店名+城市查找门店（查重用） */
export function findStoreByNameAndCity(name: string, cityName: string): Promise<Store | null> {
  return callAdmin<Store | null>({ action: 'findStoreByNameAndCity', name, cityName });
}

/** 本地代理 URL（localStorage 持久化，支持 cloudflared 隧道） */
const PROXY_KEY = 'bili_proxy_url';
const DEFAULT_PROXY = 'http://localhost:9090';

export function getProxyUrl(): string {
  try { return localStorage.getItem(PROXY_KEY) || DEFAULT_PROXY; } catch { return DEFAULT_PROXY; }
}

export function setProxyUrl(url: string): void {
  try { localStorage.setItem(PROXY_KEY, url); } catch { /* ignore */ }
}

/** 通过本地 Python 代理获取 B站数据（主方案，不走云函数） */
export async function fetchBilibiliProxy(input: { uid?: string; bvid?: string }): Promise<BilibiliFetchResult> {
  const base = getProxyUrl().replace(/\/+$/, '');
  const params = new URLSearchParams();
  if (input.bvid) params.set('bvid', input.bvid);
  if (input.uid) params.set('uid', input.uid);
  const res = await fetch(`${base}/fetch?${params}`, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`代理请求失败（HTTP ${res.status}）`);
  const json = (await res.json()) as { ok: boolean; data?: BilibiliFetchResult; error?: string };
  if (!json.ok) throw new Error(json.error || '代理返回失败');
  if (!json.data) throw new Error('代理返回数据为空');
  return json.data;
}

/** 通过本地代理将外部图片上传到云存储（主方案，不走云函数下载） */
export async function uploadImageProxy(
  directory: CloudImageDirectory,
  sourceUrl: string,
  fileName?: string
): Promise<string> {
  const base = getProxyUrl().replace(/\/+$/, '');
  const params = new URLSearchParams({ url: sourceUrl, dir: directory });
  const res = await fetch(`${base}/upload-image?${params}`, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`代理图片上传请求失败（HTTP ${res.status}）`);
  const json = (await res.json()) as { ok: boolean; data?: { base64: string; contentType: string; size: number }; error?: string };
  if (!json.ok) throw new Error(json.error || '代理图片上传失败');
  if (!json.data) throw new Error('代理返回数据为空');
  // 将 base64 发送到云函数上传到 COS
  return callAdmin<string>({
    action: 'uploadImage',
    directory,
    sourceUrl,
    base64Data: json.data.base64,
    ...(fileName ? { fileName } : {})
  });
}

/** 将外部图片（如 B站头像/封面）上传到云存储，返回 cloud:// 文件ID */
export function uploadImage(directory: CloudImageDirectory, sourceUrl: string, fileName?: string): Promise<string> {
  return callAdmin<string>({
    action: 'uploadImage',
    directory,
    sourceUrl,
    ...(fileName ? { fileName } : {})
  });
}

/** 本地文件（已转为 base64）上传到云存储，返回 cloud:// 文件ID */
export function uploadImageBase64(directory: CloudImageDirectory, base64Data: string, fileName?: string): Promise<string> {
  return callAdmin<string>({
    action: 'uploadImage',
    directory,
    sourceUrl: 'local://',
    base64Data,
    ...(fileName ? { fileName } : {})
  });
}

/** 删除云端图片文件（按 cloud:// 文件ID） */
export function deleteCloudImage(fileId: string): Promise<{ deleted: boolean }> {
  return callAdmin<{ deleted: boolean }>({
    ...writeBase('delete-cloud-image', 0),
    action: 'deleteCloudImage',
    fileId
  });
}

/** 批量反查云端图片被哪些博主 / 视频 / 门店引用 */
export function findImageReferences(fileIds: string[]): Promise<ImageReferenceMap> {
  return callAdmin<ImageReferenceMap>({ action: 'findImageReferences', fileIds });
}

/* ============ 图片管理 ============ */

export function getImage(id: string): Promise<Image> {
  return callAdmin<Image>({ action: 'getImage', id });
}

export function listImages(query: ImageQuery): Promise<ImagePage> {
  return callAdmin<ImagePage>({ action: 'listImages', ...query });
}

export function saveImage(image: ImageDraft, expectedRevision: number, operationId?: string): Promise<Image> {
  return callAdmin<Image>({
    action: 'saveImage',
    operationId: operationId ?? createOperationId('save-image'),
    confirmedProduction: true,
    expectedRevision,
    image
  });
}

export function deleteImage(id: string, expectedRevision: number, deleteFile = false): Promise<{ deletedId: string }> {
  return callAdmin<{ deletedId: string }>({
    ...writeBase('delete-image', expectedRevision),
    action: 'deleteImage',
    id,
    deleteFile
  });
}

/* ============ 写 action（统一携带幂等键 + 生产确认） ============ */

function writeBase(prefix: string, expectedRevision: number) {
  return {
    operationId: createOperationId(prefix),
    confirmedProduction: true,
    expectedRevision
  };
}

export function saveBlogger(
  blogger: BloggerDraft,
  expectedRevision: number,
  operationId?: string
): Promise<Blogger> {
  return callAdmin<Blogger>({
    action: 'saveBlogger',
    operationId: operationId ?? createOperationId('save-blogger'),
    confirmedProduction: true,
    expectedRevision,
    blogger
  });
}

export function saveStore(
  store: StoreDraft,
  expectedRevision: number,
  operationId?: string
): Promise<Store> {
  return callAdmin<Store>({
    action: 'saveStore',
    operationId: operationId ?? createOperationId('save-store'),
    confirmedProduction: true,
    expectedRevision,
    store
  });
}

export function setBloggerStatus(id: string, status: 'published' | 'offline', expectedRevision: number): Promise<Blogger> {
  return callAdmin<Blogger>({
    ...writeBase('status-blogger', expectedRevision),
    action: 'setBloggerStatus',
    id,
    status
  });
}

export function setStoreStatus(id: string, status: 'published' | 'offline', expectedRevision: number): Promise<Store> {
  return callAdmin<Store>({
    ...writeBase('status-store', expectedRevision),
    action: 'setStoreStatus',
    id,
    status
  });
}

export function saveVideo(
  video: VisitVideoDraft,
  expectedRevision: number,
  operationId?: string
): Promise<VisitVideo> {
  return callAdmin<VisitVideo>({
    action: 'saveVisitVideo',
    operationId: operationId ?? createOperationId('save-video'),
    confirmedProduction: true,
    expectedRevision,
    video
  });
}

export function setVideoStatus(id: string, status: 'published' | 'offline', expectedRevision: number): Promise<VisitVideo> {
  return callAdmin<VisitVideo>({
    ...writeBase('status-video', expectedRevision),
    action: 'setVisitVideoStatus',
    id,
    status
  });
}

export function deleteBlogger(id: string, expectedRevision: number): Promise<{ deletedId: string }> {
  return callAdmin<{ deletedId: string }>({
    ...writeBase('delete-blogger', expectedRevision),
    action: 'deleteBlogger',
    id
  });
}

export function deleteStore(id: string, expectedRevision: number): Promise<{ deletedId: string }> {
  return callAdmin<{ deletedId: string }>({
    ...writeBase('delete-store', expectedRevision),
    action: 'deleteStore',
    id
  });
}

export function deleteVideo(id: string, expectedRevision: number): Promise<{ deletedId: string }> {
  return callAdmin<{ deletedId: string }>({
    ...writeBase('delete-video', expectedRevision),
    action: 'deleteVisitVideo',
    id
  });
}

/* ============ 管理员账号管理 ============ */

export function listAdmins(query: AdminListQuery): Promise<AdminListPage> {
  return callAdmin<AdminListPage>({ action: 'listAdmins', query });
}

export function createAdmin(input: CreateAdminInput): Promise<CreateAdminResult> {
  return callAdmin<CreateAdminResult>({
    action: 'createAdmin',
    operationId: input.operationId,
    confirmedProduction: input.confirmedProduction,
    identity: input.identity,
    role: input.role,
    status: input.status
  });
}

export function updateAdmin(input: AdminUpdateInput): Promise<AdminStateSummary> {
  return callAdmin<AdminStateSummary>({
    action: 'updateAdmin',
    operationId: input.operationId,
    confirmedProduction: input.confirmedProduction,
    id: input.id,
    role: input.role,
    status: input.status
  });
}

export function resetAdminPassword(input: AdminResetPasswordInput): Promise<AdminStateSummary> {
  return callAdmin<AdminStateSummary>({
    action: 'resetAdminPassword',
    operationId: input.operationId,
    confirmedProduction: input.confirmedProduction,
    id: input.id,
    password: input.password
  });
}

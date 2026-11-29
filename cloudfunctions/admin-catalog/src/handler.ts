import { createHash, randomUUID } from 'node:crypto';
import type {
  AdminCapabilities,
  AdminListItem,
  AdminStateSummary
} from '../../shared/admin-types';
import type { Blogger } from '../../../miniprogram/models/blogger';
import type { EnvironmentKind } from '../../../miniprogram/models/environment';
import type { Store } from '../../../miniprogram/models/store';
import type { VisitVideo } from '../../../miniprogram/models/visit-video';
import { parseAdminDocument, type StoredAdminDocument } from '../../shared/admin-documents';
import {
  parseAuditDocument,
  type AdminAuditSummary,
  type AuditAction,
  type AuditTargetType,
  type StoredAuditDocument
} from '../../shared/audit-documents';
import {
  toStoredImageDocument,
  type Image,
  type ImageAssociationType
} from '../../shared/image-documents';
import {
  toStoredBloggerDocument,
  toStoredStoreDocument,
  toStoredVisitVideoDocument
} from '../../shared/catalog-documents';
import { readEnvironmentKind, requireEnvironment } from '../../shared/environment';
import { CloudFunctionError } from '../../shared/errors';
import { handleEnvelope, type CloudEnvelope } from '../../shared/envelope';
import { hashOpenId } from '../../shared/identity';
import type { CloudFunctionContext } from '../../shared/types';
import type { AdminDataSource, AdminTransaction } from './admin-data-source';
import { resolveGeocodeCandidates, type GeocoderAdapter } from './geocoder';
import { deleteCloudImage, listCloudImages, uploadImageFromUrl } from './storage';
import { fetchBilibili } from './bilibili-fetch';
import {
  parseAdminRequest,
  type AdminWriteRequest,
  type CreateAdminRequest,
  type DeleteRequest,
  type DeleteImageRequest,
  type ResolveImportBloggerRow,
  type ResolveImportRequest,
  type ResolveImportStoreRow,
  type ResetAdminPasswordRequest,
  type SaveBloggerRequest,
  type SaveImageRequest,
  type SaveStoreRequest,
  type SaveVisitVideoRequest,
  type StatusRequest,
  type UpdateAdminRequest
} from './admin-validation';

interface AuthorizedAdmin {
  adminId: string;
  environmentKind: EnvironmentKind;
  role: AdminCapabilities['role'];
}

interface CreateAdminResult {
  admin: { id: string; role: AdminCapabilities['role']; status: 'enabled' | 'disabled' };
}

export type PasswordResetter = (uid: string, password: string) => Promise<void>;

function unavailablePasswordResetter(): PasswordResetter {
  return () => Promise.reject(new CloudFunctionError('UNAVAILABLE', '密码重置服务未配置'));
}

interface ResolveImportRowResult {
  rowIndex: number;
  exists: boolean;
  id?: string;
  revision?: number;
  name?: string;
  followerCount?: number;
  nameMatches?: boolean;
}

function auditId(environmentKind: EnvironmentKind, adminId: string, operationId: string): string {
  return createHash('sha256')
    .update(`${environmentKind}:${adminId}:${operationId}`, 'utf8')
    .digest('hex');
}

function webIdentityKey(uid: string): string {
  return createHash('sha256').update(`web:${uid}`, 'utf8').digest('hex');
}

function inputHash(request: AdminWriteRequest): string {
  if (request.action === 'saveStore') {
    return createHash('sha256').update(JSON.stringify({
      store: request.store,
      expectedRevision: request.expectedRevision
    }), 'utf8').digest('hex');
  }
  if (request.action === 'saveBlogger') {
    return createHash('sha256').update(JSON.stringify({
      blogger: request.blogger,
      expectedRevision: request.expectedRevision
    }), 'utf8').digest('hex');
  }
  if (request.action === 'saveVisitVideo') {
    return createHash('sha256').update(JSON.stringify({
      video: request.video,
      expectedRevision: request.expectedRevision
    }), 'utf8').digest('hex');
  }
  if (request.action === 'createAdmin') {
    return createHash('sha256').update(JSON.stringify({
      identity: request.identity,
      role: request.role,
      status: request.status
    }), 'utf8').digest('hex');
  }
  if (request.action === 'updateAdmin') {
    return createHash('sha256').update(JSON.stringify({
      id: request.id,
      role: request.role,
      status: request.status
    }), 'utf8').digest('hex');
  }
  if (request.action === 'resetAdminPassword') {
    return createHash('sha256').update(JSON.stringify({
      id: request.id,
      password: request.password
    }), 'utf8').digest('hex');
  }
  if (request.action === 'deleteStore'
    || request.action === 'deleteBlogger'
    || request.action === 'deleteVisitVideo') {
    return createHash('sha256').update(JSON.stringify({
      id: request.id,
      expectedRevision: request.expectedRevision
    }), 'utf8').digest('hex');
  }
  const statusRequest = request as StatusRequest;
  return createHash('sha256').update(JSON.stringify({
    id: statusRequest.id,
    status: statusRequest.status,
    expectedRevision: statusRequest.expectedRevision
  }), 'utf8').digest('hex');
}

function requireProductionConfirmation(
  environmentKind: EnvironmentKind,
  confirmed: boolean
): void {
  if (environmentKind === 'production' && confirmed !== true) {
    throw new CloudFunctionError('FORBIDDEN', '正式环境写入需要明确确认');
  }
}

async function authorize(
  context: CloudFunctionContext,
  source: AdminDataSource,
  environment: Record<string, string | undefined>
): Promise<AuthorizedAdmin> {
  const candidates: string[] = [];
  if (context.openId) candidates.push(hashOpenId(context.openId));
  if (context.uid) candidates.push(webIdentityKey(context.uid));
  if (candidates.length === 0) {
    throw new CloudFunctionError('UNAUTHENTICATED', '无法确认用户身份');
  }
  for (const candidate of candidates) {
    const adminValue = await source.getAdmin(candidate);
    if (adminValue === null) continue;
    const admin = parseAdminDocument(adminValue);
    if (admin._id !== candidate || admin.status !== 'enabled') continue;
    const configured = readEnvironmentKind(environment.APP_ENV_KIND);
    const stored = await source.getEnvironmentKind();
    if (stored === null) throw new CloudFunctionError('UNAVAILABLE', '数据库尚未初始化');
    requireEnvironment(configured, stored);
    return { adminId: candidate, environmentKind: configured, role: admin.role };
  }
  throw new CloudFunctionError('FORBIDDEN', '没有管理员权限');
}

function requireCurrentRevision(
  value: Store | Blogger | VisitVideo | Image | null,
  expectedRevision: number
): void {
  if (value === null) {
    if (expectedRevision !== 0) throw new CloudFunctionError('CONFLICT', '目录版本已经变化');
    return;
  }
  if (value.revision !== expectedRevision) {
    throw new CloudFunctionError('CONFLICT', '目录版本已经变化');
  }
}

function visitVideoId(bvid: string): string {
  return `video-bilibili-${bvid}`;
}

function followerLabel(count: number): string {
  if (count < 10_000) return `${count}粉丝`;
  return `${(count / 10_000).toFixed(1).replace(/\.0$/, '')}万粉丝`;
}

async function requireVideoReferences(
  tx: AdminTransaction,
  bloggerId: string,
  storeIds: readonly string[],
  requirePublished: boolean
): Promise<void> {
  const blogger = await tx.getBlogger(bloggerId);
  if (blogger === null) throw new CloudFunctionError('NOT_FOUND', '关联博主不存在');
  for (const storeId of storeIds) {
    const store = await tx.getStore(storeId);
    if (store === null) throw new CloudFunctionError('NOT_FOUND', '关联门店不存在');
    if (!blogger.storeIds.includes(storeId) || !store.bloggerIds.includes(bloggerId)) {
      throw new CloudFunctionError('CONFLICT', '博主与门店关系尚未同步');
    }
    if (requirePublished && store.status !== 'published') {
      throw new CloudFunctionError('CONFLICT', '关联门店尚未发布');
    }
  }
  if (requirePublished && blogger.status !== 'published') {
    throw new CloudFunctionError('CONFLICT', '关联博主尚未发布');
  }
}

function sameValues(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function addValue(values: readonly string[], value: string): string[] {
  return [...new Set([...values, value])];
}

function removeValue(values: readonly string[], value: string): string[] {
  return [...new Set(values.filter((item) => item !== value))];
}

async function syncStoreBloggers(
  tx: AdminTransaction,
  storeId: string,
  beforeIds: readonly string[],
  afterIds: readonly string[],
  now: number
): Promise<void> {
  const allIds = [...new Set([...beforeIds, ...afterIds])];
  for (const bloggerId of allIds) {
    const blogger = await tx.getBlogger(bloggerId);
    if (blogger === null) throw new CloudFunctionError('NOT_FOUND', '关联博主不存在');
    const storeIds = afterIds.includes(bloggerId)
      ? addValue(blogger.storeIds, storeId)
      : removeValue(blogger.storeIds, storeId);
    if (!sameValues(storeIds, blogger.storeIds)) {
      await tx.putBlogger(toStoredBloggerDocument({
        ...blogger,
        storeIds,
        revision: blogger.revision + 1,
        updatedAt: now
      }));
    }
  }
}

async function syncBloggerStores(
  tx: AdminTransaction,
  bloggerId: string,
  beforeIds: readonly string[],
  afterIds: readonly string[],
  now: number
): Promise<void> {
  const allIds = [...new Set([...beforeIds, ...afterIds])];
  for (const storeId of allIds) {
    const store = await tx.getStore(storeId);
    if (store === null) throw new CloudFunctionError('NOT_FOUND', '关联门店不存在');
    const bloggerIds = afterIds.includes(storeId)
      ? addValue(store.bloggerIds, bloggerId)
      : removeValue(store.bloggerIds, bloggerId);
    if (!sameValues(bloggerIds, store.bloggerIds)) {
      await tx.putStore(toStoredStoreDocument({
        ...store,
        bloggerIds,
        revision: store.revision + 1,
        updatedAt: now
      }));
    }
  }
}

function checkExistingAudit(
  existing: StoredAuditDocument,
  action: AuditAction,
  targetType: AuditTargetType,
  targetId: string,
  hash: string
): Store | Blogger | VisitVideo | AdminAuditSummary | Image | null {
  if (existing.action !== action
    || existing.targetType !== targetType
    || existing.targetId !== targetId
    || existing.inputHash !== hash) {
    throw new CloudFunctionError('CONFLICT', '操作标识已被其他请求使用');
  }
  return existing.after;
}

function createAudit(
  id: string,
  authorization: AuthorizedAdmin,
  request: AdminWriteRequest,
  context: CloudFunctionContext,
  targetType: AuditTargetType,
  targetId: string,
  hash: string,
  before: Store | Blogger | VisitVideo | AdminAuditSummary | Image | null,
  after: Store | Blogger | VisitVideo | AdminAuditSummary | Image | null,
  now: number
): StoredAuditDocument {
  return parseAuditDocument({
    _id: id,
    actorAdminId: authorization.adminId,
    environmentKind: authorization.environmentKind,
    action: request.action,
    targetType,
    targetId,
    operationId: request.operationId,
    requestId: context.requestId,
    inputHash: hash,
    before,
    after,
    createdAt: now
  });
}

async function saveStore(
  tx: AdminTransaction,
  request: SaveStoreRequest,
  authorization: AuthorizedAdmin,
  context: CloudFunctionContext
): Promise<Store> {
  const id = auditId(authorization.environmentKind, authorization.adminId, request.operationId);
  const hash = inputHash(request);
  const existingAudit = await tx.getAudit(id);
  const targetId = request.store.id ?? existingAudit?.targetId ?? randomUUID();
  if (existingAudit !== null) {
    return checkExistingAudit(existingAudit, request.action, 'store', targetId, hash) as Store;
  }

  const current = request.store.id === undefined ? null : await tx.getStore(targetId);
  requireCurrentRevision(current, request.expectedRevision);
  const now = Date.now();
  const next: Store = {
    id: targetId,
    name: request.store.name,
    category: request.store.category,
    averagePriceCents: request.store.averagePriceCents,
    cityName: request.store.cityName,
    ...(request.store.cityCode === undefined ? {} : { cityCode: request.store.cityCode }),
    address: request.store.address,
    latitude: request.store.latitude,
    longitude: request.store.longitude,
    coordinateSystem: 'gcj02',
    dataSource: request.store.dataSource,
    imagePath: request.store.imagePath,
    bloggerIds: request.store.bloggerIds,
    tags: request.store.tags,
    ...(request.store.poiTags === undefined ? {} : { poiTags: request.store.poiTags }),
    isLocalSpecialty: request.store.isLocalSpecialty,
    ...(request.store.businessHours === undefined
      ? {}
      : { businessHours: request.store.businessHours }),
    status: current?.status ?? 'draft',
    revision: (current?.revision ?? 0) + 1,
    createdAt: current?.createdAt ?? now,
    updatedAt: now
  };
  await syncStoreBloggers(tx, targetId, current?.bloggerIds ?? [], next.bloggerIds, now);
  await tx.putStore(toStoredStoreDocument(next));
  await tx.putAudit(createAudit(
    id,
    authorization,
    request,
    context,
    'store',
    targetId,
    hash,
    current,
    next,
    now
  ));
  return next;
}

async function saveBlogger(
  tx: AdminTransaction,
  request: SaveBloggerRequest,
  authorization: AuthorizedAdmin,
  context: CloudFunctionContext
): Promise<Blogger> {
  const id = auditId(authorization.environmentKind, authorization.adminId, request.operationId);
  const hash = inputHash(request);
  const existingAudit = await tx.getAudit(id);
  const targetId = request.blogger.id ?? existingAudit?.targetId ?? randomUUID();
  if (existingAudit !== null) {
    return checkExistingAudit(existingAudit, request.action, 'blogger', targetId, hash) as Blogger;
  }

  const current = request.blogger.id === undefined ? null : await tx.getBlogger(targetId);
  requireCurrentRevision(current, request.expectedRevision);
  const now = Date.now();
  const next: Blogger = {
    id: targetId,
    name: request.blogger.name,
    bio: request.blogger.bio,
    avatarPath: request.blogger.avatarPath,
    followerLabel: followerLabel(request.blogger.followerCount),
    platform: 'bilibili',
    platformAccountId: request.blogger.platformAccountId,
    platformUrl: request.blogger.platformUrl,
    followerCount: request.blogger.followerCount,
    followerCountUpdatedAt: request.blogger.followerCountUpdatedAt,
    regions: request.blogger.regions,
    storeIds: request.blogger.storeIds,
    status: current?.status ?? 'draft',
    revision: (current?.revision ?? 0) + 1,
    createdAt: current?.createdAt ?? now,
    updatedAt: now
  };
  await syncBloggerStores(tx, targetId, current?.storeIds ?? [], next.storeIds, now);
  await tx.putBlogger(toStoredBloggerDocument(next));
  await tx.putAudit(createAudit(
    id,
    authorization,
    request,
    context,
    'blogger',
    targetId,
    hash,
    current,
    next,
    now
  ));
  return next;
}

async function saveVisitVideo(
  tx: AdminTransaction,
  request: SaveVisitVideoRequest,
  authorization: AuthorizedAdmin,
  context: CloudFunctionContext
): Promise<VisitVideo> {
  const id = auditId(authorization.environmentKind, authorization.adminId, request.operationId);
  const hash = inputHash(request);
  const existingAudit = await tx.getAudit(id);
  const targetId = visitVideoId(request.video.bvid);
  if (existingAudit !== null) {
    return checkExistingAudit(existingAudit, request.action, 'visit_video', targetId, hash) as VisitVideo;
  }

  const current = await tx.getVisitVideo(targetId);
  if (current !== null && request.expectedRevision === 0) {
    return current;
  }
  requireCurrentRevision(current, request.expectedRevision);
  await requireVideoReferences(tx, request.video.bloggerId, request.video.storeIds, false);
  const now = Date.now();
  const next: VisitVideo = {
    id: targetId,
    platform: 'bilibili',
    bvid: request.video.bvid,
    sourceUrl: `https://www.bilibili.com/video/${request.video.bvid}`,
    coverPath: request.video.coverPath,
    ...(request.video.title === undefined ? {} : {
      title: request.video.title,
      viewCount: request.video.viewCount,
      publishedAt: request.video.publishedAt
    }),
    bloggerId: request.video.bloggerId,
    storeIds: request.video.storeIds,
    status: current?.status ?? 'draft',
    revision: (current?.revision ?? 0) + 1,
    createdAt: current?.createdAt ?? now,
    updatedAt: now
  };
  await tx.putVisitVideo(toStoredVisitVideoDocument(next));
  await tx.putAudit(createAudit(
    id,
    authorization,
    request,
    context,
    'visit_video',
    targetId,
    hash,
    current,
    next,
    now
  ));
  return next;
}

async function setStatus(
  tx: AdminTransaction,
  request: StatusRequest,
  authorization: AuthorizedAdmin,
  context: CloudFunctionContext
): Promise<Store | Blogger | VisitVideo> {
  const targetType: AuditTargetType = request.action === 'setStoreStatus'
    ? 'store'
    : request.action === 'setBloggerStatus'
      ? 'blogger'
      : 'visit_video';
  const id = auditId(authorization.environmentKind, authorization.adminId, request.operationId);
  const hash = inputHash(request);
  const existingAudit = await tx.getAudit(id);
  if (existingAudit !== null) {
    return checkExistingAudit(
      existingAudit,
      request.action,
      targetType,
      request.id,
      hash
    ) as Store | Blogger | VisitVideo;
  }

  const current = targetType === 'store'
    ? await tx.getStore(request.id)
    : targetType === 'blogger'
      ? await tx.getBlogger(request.id)
      : await tx.getVisitVideo(request.id);
  requireCurrentRevision(current, request.expectedRevision);
  if (current === null) throw new CloudFunctionError('NOT_FOUND', '没有找到对应目录内容');
  if (targetType === 'visit_video' && request.status === 'published') {
    const video = current as VisitVideo;
    await requireVideoReferences(tx, video.bloggerId, video.storeIds, true);
  }
  const now = Date.now();
  const next = { ...current, status: request.status, revision: current.revision + 1, updatedAt: now };
  if (targetType === 'store') await tx.putStore(toStoredStoreDocument(next as Store));
  else if (targetType === 'blogger') await tx.putBlogger(toStoredBloggerDocument(next as Blogger));
  else await tx.putVisitVideo(toStoredVisitVideoDocument(next as VisitVideo));
  await tx.putAudit(createAudit(
    id,
    authorization,
    request,
    context,
    targetType,
    request.id,
    hash,
    current,
    next,
    now
  ));
  return next;
}

async function deleteEntity(
  tx: AdminTransaction,
  request: DeleteRequest,
  authorization: AuthorizedAdmin,
  context: CloudFunctionContext
): Promise<{ deletedId: string }> {
  const targetType: AuditTargetType = request.action === 'deleteStore'
    ? 'store'
    : request.action === 'deleteBlogger'
      ? 'blogger'
      : 'visit_video';
  const id = auditId(authorization.environmentKind, authorization.adminId, request.operationId);
  const hash = inputHash(request);
  const existingAudit = await tx.getAudit(id);
  if (existingAudit !== null) {
    checkExistingAudit(existingAudit, request.action, targetType, request.id, hash);
    return { deletedId: request.id };
  }

  const current = targetType === 'store'
    ? await tx.getStore(request.id)
    : targetType === 'blogger'
      ? await tx.getBlogger(request.id)
      : await tx.getVisitVideo(request.id);
  requireCurrentRevision(current, request.expectedRevision);
  if (current === null) throw new CloudFunctionError('NOT_FOUND', '没有找到对应目录内容');
  if (targetType === 'blogger') {
    const video = await tx.findVisitVideoByBloggerId(request.id);
    if (video !== null) throw new CloudFunctionError('CONFLICT', '该博主存在关联探店视频，请先删除视频');
  }
  if (targetType === 'store') {
    const video = await tx.findVisitVideoReferencingStore(request.id);
    if (video !== null) throw new CloudFunctionError('CONFLICT', '该门店被探店视频引用，请先解除引用');
  }
  const now = Date.now();
  if (targetType === 'store') {
    await syncStoreBloggers(tx, request.id, (current as Store).bloggerIds, [], now);
    await tx.removeStore(request.id);
  } else if (targetType === 'blogger') {
    await syncBloggerStores(tx, request.id, (current as Blogger).storeIds, [], now);
    await tx.removeBlogger(request.id);
  } else {
    await tx.removeVisitVideo(request.id);
  }
  await tx.putAudit(createAudit(
    id,
    authorization,
    request,
    context,
    targetType,
    request.id,
    hash,
    current,
    null,
    now
  ));
  return { deletedId: request.id };
}

async function resolveImageAssociationLabel(
  tx: AdminTransaction,
  associationType: ImageAssociationType,
  associationId: string
): Promise<string> {
  if (associationType === 'blogger') {
    const blogger = await tx.getBlogger(associationId);
    return blogger?.name ?? '博主';
  }
  if (associationType === 'video') {
    const video = await tx.getVisitVideo(associationId);
    return video?.title ?? '探店视频';
  }
  const store = await tx.getStore(associationId);
  return store?.name ?? '门店';
}

async function syncImageEntitySlot(
  tx: AdminTransaction,
  associationType: ImageAssociationType,
  associationId: string,
  fileId: string
): Promise<void> {
  if (associationType === 'blogger') {
    const entity = await tx.getBlogger(associationId);
    if (entity === null) throw new CloudFunctionError('NOT_FOUND', '没有找到对应博主');
    await tx.putBlogger(toStoredBloggerDocument({ ...entity, avatarPath: fileId }));
    return;
  }
  if (associationType === 'video') {
    const entity = await tx.getVisitVideo(associationId);
    if (entity === null) throw new CloudFunctionError('NOT_FOUND', '没有找到对应探店视频');
    await tx.putVisitVideo(toStoredVisitVideoDocument({ ...entity, coverPath: fileId }));
    return;
  }
  const entity = await tx.getStore(associationId);
  if (entity === null) throw new CloudFunctionError('NOT_FOUND', '没有找到对应门店');
  await tx.putStore(toStoredStoreDocument({ ...entity, imagePath: fileId }));
}

async function clearImageEntitySlot(
  tx: AdminTransaction,
  associationType: ImageAssociationType,
  associationId: string,
  fileId: string
): Promise<void> {
  if (associationType === 'blogger') {
    const entity = await tx.getBlogger(associationId);
    if (entity !== null && entity.avatarPath === fileId) {
      await tx.putBlogger(toStoredBloggerDocument({ ...entity, avatarPath: '' }));
    }
    return;
  }
  if (associationType === 'video') {
    const entity = await tx.getVisitVideo(associationId);
    if (entity !== null && entity.coverPath === fileId) {
      await tx.putVisitVideo(toStoredVisitVideoDocument({ ...entity, coverPath: '' }));
    }
    return;
  }
  const entity = await tx.getStore(associationId);
  if (entity !== null && entity.imagePath === fileId) {
    await tx.putStore(toStoredStoreDocument({ ...entity, imagePath: '' }));
  }
}

async function saveImage(
  tx: AdminTransaction,
  request: SaveImageRequest,
  authorization: AuthorizedAdmin,
  context: CloudFunctionContext
): Promise<Image> {
  const id = auditId(authorization.environmentKind, authorization.adminId, request.operationId);
  const hash = inputHash(request);
  const existingAudit = await tx.getAudit(id);
  const targetId = request.image.id ?? existingAudit?.targetId ?? randomUUID();
  if (existingAudit !== null) {
    return checkExistingAudit(existingAudit, request.action, 'image', targetId, hash) as Image;
  }

  const current = request.image.id === undefined ? null : await tx.getImage(targetId);
  requireCurrentRevision(current, request.expectedRevision);
  const now = Date.now();
  const next: Image = {
    id: targetId,
    fileId: request.image.fileId,
    directory: request.image.directory,
    title: request.image.title,
    associationType: request.image.associationType,
    associationId: request.image.associationId,
    status: current?.status ?? request.image.status,
    revision: (current?.revision ?? 0) + 1,
    createdAt: current?.createdAt ?? now,
    updatedAt: now
  };

  if (current !== null && current.associationType !== null && current.associationId !== null
    && (current.associationType !== next.associationType || current.associationId !== next.associationId)) {
    await clearImageEntitySlot(tx, current.associationType, current.associationId, current.fileId);
  }

  if (next.associationType !== null && next.associationId !== null) {
    const previous = await tx.findImageByAssociation(next.associationType, next.associationId);
    if (previous !== null && previous.id !== next.id) {
      await tx.putImage(toStoredImageDocument({
        ...previous,
        associationType: null,
        associationId: null,
        revision: previous.revision + 1,
        updatedAt: now
      }));
    }
    await syncImageEntitySlot(tx, next.associationType, next.associationId, next.fileId);
  }

  await tx.putImage(toStoredImageDocument(next));
  await tx.putAudit(createAudit(id, authorization, request, context, 'image', targetId, hash, current, next, now));
  return next;
}

async function deleteImage(
  tx: AdminTransaction,
  request: DeleteImageRequest,
  authorization: AuthorizedAdmin,
  context: CloudFunctionContext
): Promise<{ deletedId: string; fileId: string }> {
  const id = auditId(authorization.environmentKind, authorization.adminId, request.operationId);
  const hash = inputHash(request);
  const existingAudit = await tx.getAudit(id);
  if (existingAudit !== null) {
    checkExistingAudit(existingAudit, request.action, 'image', request.id, hash);
    return { deletedId: request.id, fileId: '' };
  }
  const current = await tx.getImage(request.id);
  requireCurrentRevision(current, request.expectedRevision);
  if (current === null) throw new CloudFunctionError('NOT_FOUND', '没有找到对应图片');
  if (current.associationType !== null) {
    const label = current.associationId === null
      ? '关联主体'
      : await resolveImageAssociationLabel(tx, current.associationType, current.associationId);
    throw new CloudFunctionError('CONFLICT', `该图片已关联${label}，请先解除关联后再删除`);
  }
  const now = Date.now();
  await tx.removeImage(request.id);
  await tx.putAudit(createAudit(id, authorization, request, context, 'image', request.id, hash, current, null, now));
  // 仅当显式要求删除云端源文件时才返回 fileId（触发云存储删除）；
  // 来源云端文件夹的图片只解除管理时保留源文件。
  return { deletedId: request.id, fileId: request.deleteFile === false ? '' : current.fileId };
}

async function createAdmin(
  tx: AdminTransaction,
  request: CreateAdminRequest,
  authorization: AuthorizedAdmin,
  context: CloudFunctionContext
): Promise<CreateAdminResult> {
  if (authorization.role !== 'super_admin') {
    throw new CloudFunctionError('FORBIDDEN', '没有管理员权限');
  }
  const identityKey = request.identity.kind === 'web'
    ? webIdentityKey(request.identity.uid)
    : hashOpenId(request.identity.openId);
  const id = auditId(authorization.environmentKind, authorization.adminId, request.operationId);
  const hash = inputHash(request);
  const existingAudit = await tx.getAudit(id);
  if (existingAudit !== null) {
    const summary = checkExistingAudit(
      existingAudit,
      request.action,
      'admin',
      identityKey,
      hash
    ) as AdminAuditSummary;
    return { admin: summary };
  }
  if (await tx.getAdmin(identityKey) !== null) {
    throw new CloudFunctionError('CONFLICT', '管理员已存在');
  }
  const now = Date.now();
  const next: StoredAdminDocument = {
    _id: identityKey,
    role: request.role,
    status: request.status,
    createdByAdminId: authorization.adminId,
    createdAt: now,
    updatedAt: now
  };
  const summary: AdminAuditSummary = { id: identityKey, role: next.role, status: next.status };
  await tx.putAdmin(next);
  await tx.putAudit(createAudit(
    id,
    authorization,
    request,
    context,
    'admin',
    identityKey,
    hash,
    null,
    summary,
    now
  ));
  return { admin: summary };
}

function requireAdminManagement(authorization: AuthorizedAdmin): void {
  if (authorization.role !== 'super_admin') {
    throw new CloudFunctionError('FORBIDDEN', '没有管理员权限');
  }
}

async function updateAdmin(
  tx: AdminTransaction,
  request: UpdateAdminRequest,
  authorization: AuthorizedAdmin,
  context: CloudFunctionContext
): Promise<AdminStateSummary> {
  requireAdminManagement(authorization);
  const id = auditId(authorization.environmentKind, authorization.adminId, request.operationId);
  const hash = inputHash(request);
  const existingAudit = await tx.getAudit(id);
  if (existingAudit !== null) {
    return checkExistingAudit(
      existingAudit,
      request.action,
      'admin',
      request.id,
      hash
    ) as AdminStateSummary;
  }
  const current = await tx.getAdmin(request.id);
  if (current === null) throw new CloudFunctionError('NOT_FOUND', '没有找到对应管理员');
  if (current._id === authorization.adminId) {
    throw new CloudFunctionError('CONFLICT', '不能修改自己的管理员账号');
  }
  if (current.role === 'super_admin' && current.status === 'enabled'
    && (request.role !== 'super_admin' || request.status !== 'enabled')) {
    const enabledSuperAdmins = await tx.countEnabledSuperAdmins();
    if (enabledSuperAdmins <= 1) {
      throw new CloudFunctionError('CONFLICT', '不能停用或降级最后一个启用的超级管理员');
    }
  }
  const now = Date.now();
  const next: StoredAdminDocument = {
    ...current,
    role: request.role,
    status: request.status,
    updatedAt: now
  };
  const before: AdminAuditSummary = { id: current._id, role: current.role, status: current.status };
  const after: AdminAuditSummary = { id: next._id, role: next.role, status: next.status };
  await tx.putAdmin(next);
  await tx.putAudit(createAudit(
    id,
    authorization,
    request,
    context,
    'admin',
    request.id,
    hash,
    before,
    after,
    now
  ));
  return after;
}

async function resetAdminPassword(
  tx: AdminTransaction,
  request: ResetAdminPasswordRequest,
  authorization: AuthorizedAdmin,
  context: CloudFunctionContext,
  resetPassword: PasswordResetter
): Promise<AdminStateSummary> {
  requireAdminManagement(authorization);
  const id = auditId(authorization.environmentKind, authorization.adminId, request.operationId);
  const hash = inputHash(request);
  const existingAudit = await tx.getAudit(id);
  if (existingAudit !== null) {
    return checkExistingAudit(
      existingAudit,
      request.action,
      'admin',
      request.id,
      hash
    ) as AdminStateSummary;
  }
  const current = await tx.getAdmin(request.id);
  if (current === null) throw new CloudFunctionError('NOT_FOUND', '没有找到对应管理员');
  if (current._id === authorization.adminId) {
    throw new CloudFunctionError('CONFLICT', '不能重置自己的密码');
  }
  const identity = current.identity;
  if (identity === undefined || identity.kind !== 'web') {
    throw new CloudFunctionError('CONFLICT', '该管理员不支持重置密码');
  }
  await resetPassword(identity.uid, request.password);
  const now = Date.now();
  const summary: AdminAuditSummary = { id: current._id, role: current.role, status: current.status };
  await tx.putAudit(createAudit(
    id,
    authorization,
    request,
    context,
    'admin',
    request.id,
    hash,
    summary,
    summary,
    now
  ));
  return summary;
}

async function resolveImport(
  source: AdminDataSource,
  request: ResolveImportRequest
): Promise<{ type: 'blogger' | 'store'; results: ResolveImportRowResult[] }> {
  if (request.type === 'blogger') {
    const results: ResolveImportRowResult[] = [];
    for (const row of request.rows as ResolveImportBloggerRow[]) {
      results.push(await resolveBloggerRow(source, row));
    }
    return { type: 'blogger', results };
  }
  const results: ResolveImportRowResult[] = [];
  for (const row of request.rows as ResolveImportStoreRow[]) {
    results.push(await resolveStoreRow(source, row));
  }
  return { type: 'store', results };
}

async function resolveBloggerRow(
  source: AdminDataSource,
  row: ResolveImportBloggerRow
): Promise<ResolveImportRowResult> {
  const blogger = await source.findBloggerByPlatformAccountId(row.platformAccountId);
  if (blogger === null) {
    return { rowIndex: row.rowIndex, exists: false, nameMatches: true };
  }
  if (blogger.name !== row.name) {
    return { rowIndex: row.rowIndex, exists: false, nameMatches: false };
  }
  return {
    rowIndex: row.rowIndex,
    exists: true,
    nameMatches: true,
    id: blogger.id,
    revision: blogger.revision,
    name: blogger.name,
    followerCount: blogger.followerCount
  };
}

async function resolveStoreRow(
  source: AdminDataSource,
  row: ResolveImportStoreRow
): Promise<ResolveImportRowResult> {
  const store = await source.findStoreByNameAndCity(row.name, row.cityName);
  if (store === null) {
    return { rowIndex: row.rowIndex, exists: false, nameMatches: true };
  }
  return {
    rowIndex: row.rowIndex,
    exists: true,
    nameMatches: true,
    id: store.id,
    revision: store.revision,
    name: store.name
  };
}

async function runWrite(
  source: AdminDataSource,
  request: AdminWriteRequest,
  authorization: AuthorizedAdmin,
  context: CloudFunctionContext,
  resetPassword: PasswordResetter
): Promise<Store | Blogger | VisitVideo | Image | CreateAdminResult | AdminStateSummary | { deletedId: string } | { deletedId: string; fileId: string }> {
  requireProductionConfirmation(authorization.environmentKind, request.confirmedProduction);
  try {
    return await source.transaction<
      Store | Blogger | VisitVideo | Image | CreateAdminResult | AdminStateSummary | { deletedId: string } | { deletedId: string; fileId: string }
    >((tx) => {
      if (request.action === 'saveStore') return saveStore(tx, request, authorization, context);
      if (request.action === 'saveBlogger') return saveBlogger(tx, request, authorization, context);
      if (request.action === 'saveVisitVideo') return saveVisitVideo(tx, request, authorization, context);
      if (request.action === 'saveImage') return saveImage(tx, request, authorization, context);
      if (request.action === 'createAdmin') return createAdmin(tx, request, authorization, context);
      if (request.action === 'updateAdmin') return updateAdmin(tx, request, authorization, context);
      if (request.action === 'resetAdminPassword') {
        return resetAdminPassword(tx, request, authorization, context, resetPassword);
      }
      if (request.action === 'deleteStore'
        || request.action === 'deleteBlogger'
        || request.action === 'deleteVisitVideo') {
        return deleteEntity(tx, request, authorization, context);
      }
      if (request.action === 'deleteImage') {
        return deleteImage(tx, request, authorization, context);
      }
      return setStatus(tx, request as StatusRequest, authorization, context);
    });
  } catch (error) {
    if (error instanceof CloudFunctionError) {
      if (error.code === 'UNAVAILABLE') {
        logWriteTransactionFailure(request, context, 'dependency_unavailable');
      }
      throw error;
    }
    logWriteTransactionFailure(request, context, 'unexpected_exception');
    throw new CloudFunctionError('UNAVAILABLE', '管理员目录服务暂时不可用');
  }
}

function isWriteRequest(request: ReturnType<typeof parseAdminRequest>): request is AdminWriteRequest {
  return request.action === 'saveStore'
    || request.action === 'saveBlogger'
    || request.action === 'saveVisitVideo'
    || request.action === 'setStoreStatus'
    || request.action === 'setBloggerStatus'
    || request.action === 'setVisitVideoStatus'
    || request.action === 'deleteStore'
    || request.action === 'deleteBlogger'
    || request.action === 'deleteVisitVideo'
    || request.action === 'saveImage'
    || request.action === 'deleteImage'
    || request.action === 'createAdmin'
    || request.action === 'updateAdmin'
    || request.action === 'resetAdminPassword';
}

function logWriteTransactionFailure(
  request: AdminWriteRequest,
  context: CloudFunctionContext,
  failureKind: 'dependency_unavailable' | 'unexpected_exception'
): void {
  console.info(JSON.stringify({
    diagnostic: 'admin-catalog-write-transaction-failure',
    requestId: context.requestId,
    action: request.action,
    stage: 'transaction',
    failureKind,
    errorCode: 'UNAVAILABLE'
  }));
}

function logTestInvalidRequestFields(
  event: unknown,
  environment: Record<string, string | undefined>,
  error: unknown
): void {
  if (environment.APP_ENV_KIND !== 'test'
    || !(error instanceof CloudFunctionError)
    || error.code !== 'INVALID_ARGUMENT'
    || event === null
    || typeof event !== 'object'
    || Array.isArray(event)) {
    return;
  }
  console.info(JSON.stringify({
    diagnostic: 'test-admin-catalog-invalid-request-fields',
    fields: Object.keys(event).sort()
  }));
}

export function handleAdminCatalog(
  event: unknown,
  context: CloudFunctionContext,
  source: AdminDataSource,
  environment: Record<string, string | undefined>,
  geocoder: GeocoderAdapter = resolveGeocodeCandidates,
  resetPassword: PasswordResetter = unavailablePasswordResetter()
): Promise<CloudEnvelope<unknown>> {
  return handleEnvelope(context.requestId, async () => {
    let request: ReturnType<typeof parseAdminRequest>;
    try {
      request = parseAdminRequest(event);
    } catch (error) {
      logTestInvalidRequestFields(event, environment, error);
      throw error;
    }
    const authorization = await authorize(context, source, environment);
    if (request.action === 'geocodeAddress') {
      const key = environment.TENCENT_MAP_KEY;
      if (!key) throw new CloudFunctionError('UNAVAILABLE', '地图解析服务未配置');
      return geocoder({ keyword: request.keyword, city: request.city, key });
    }
    if (request.action === 'listCloudImages') {
      return listCloudImages(request.directory);
    }
    if (request.action === 'fetchBilibili') {
      return fetchBilibili({ uid: request.uid, bvid: request.bvid });
    }
    if (request.action === 'uploadImage') {
      return uploadImageFromUrl(request.directory, request.sourceUrl, request.base64Data, request.fileName);
    }
    if (request.action === 'deleteCloudImage') {
      requireProductionConfirmation(authorization.environmentKind, request.confirmedProduction);
      await deleteCloudImage(request.fileId);
      return { deleted: true };
    }
    if (request.action === 'getCapabilities') {
      return {
        environmentKind: authorization.environmentKind,
        role: authorization.role,
        canManageCatalog: true,
        canViewAudit: true,
        requiresProductionConfirmation: authorization.environmentKind === 'production'
      } satisfies AdminCapabilities;
    }
    if (request.action === 'getDashboard') return source.getDashboard();
    if (request.action === 'listStores') return source.listStores(request.query);
    if (request.action === 'listBloggers') return source.listBloggers(request.query);
    if (request.action === 'listVisitVideos') return source.listVisitVideos(request.query);
    if (request.action === 'listAuditLogs') return source.listAuditLogs(request.query);
    if (request.action === 'listFeedback') return source.listFeedback(request.query);
    if (request.action === 'reviewFeedback') {
      if (!request.confirmedProduction) {
        throw new CloudFunctionError('FORBIDDEN', '生产环境写操作需要确认');
      }
      await source.reviewFeedback(
        request.id,
        request.status,
        request.handleNote,
        authorization.adminId,
        Date.now()
      );
      return { id: request.id, status: request.status };
    }
    if (request.action === 'listAdmins') {
      requireAdminManagement(authorization);
      const page = await source.listAdmins(request.query);
      const items: AdminListItem[] = page.items.map((item) => ({
        ...item,
        canResetPassword: item.identityKind === 'web',
        isSelf: item.id === authorization.adminId
      }));
      return { items, page: page.page, pageSize: page.pageSize, hasMore: page.hasMore };
    }
    if (request.action === 'getStore') {
      const value = await source.getStore(request.id);
      if (value === null) throw new CloudFunctionError('NOT_FOUND', '没有找到对应目录内容');
      return value;
    }
    if (request.action === 'getBlogger') {
      const value = await source.getBlogger(request.id);
      if (value === null) throw new CloudFunctionError('NOT_FOUND', '没有找到对应目录内容');
      return value;
    }
    if (request.action === 'getVisitVideo') {
      const value = await source.getVisitVideo(request.id);
      if (value === null) throw new CloudFunctionError('NOT_FOUND', '没有找到对应探店视频');
      return value;
    }
    if (request.action === 'getImage') {
      const value = await source.getImage(request.id);
      if (value === null) throw new CloudFunctionError('NOT_FOUND', '没有找到对应图片');
      return value;
    }
    if (request.action === 'listImages') {
      return source.listImages({
        page: request.page,
        pageSize: request.pageSize,
        directory: request.directory,
        associationType: request.associationType,
        status: request.status
      });
    }
    if (request.action === 'findBloggerByPlatformAccountId') {
      return source.findBloggerByPlatformAccountId(request.platformAccountId);
    }
    if (request.action === 'findVisitVideoByBvid') {
      const id = `video-bilibili-${request.bvid}`;
      return source.getVisitVideo(id);
    }
    if (request.action === 'findStoreByNameAndCity') {
      return source.findStoreByNameAndCity(request.name, request.cityName);
    }
    if (request.action === 'findImageReferences') {
      return source.findImageReferences(request.fileIds);
    }
    if (request.action === 'resolveImport') return resolveImport(source, request);
    if (isWriteRequest(request)) {
      const result = await runWrite(source, request, authorization, context, resetPassword);
      if ('fileId' in result && result.fileId) {
        try {
          await deleteCloudImage(result.fileId);
        } catch (error) {
          console.error(JSON.stringify({
            diagnostic: 'admin-catalog-image-cloud-delete-failed',
            fileId: result.fileId,
            error: String(error)
          }));
        }
      }
      return result;
    }
    throw new CloudFunctionError('INTERNAL', '管理员目录操作路由无效');
  });
}

import type { Blogger } from '../../miniprogram/models/blogger';
import type { EnvironmentKind } from '../../miniprogram/models/environment';
import type { Store } from '../../miniprogram/models/store';
import type { VisitVideo } from '../../miniprogram/models/visit-video';
import {
  parseBloggerDocument,
  parseStoreDocument,
  parseVisitVideoDocument,
  toStoredBloggerDocument,
  toStoredStoreDocument,
  toStoredVisitVideoDocument
} from './catalog-documents';
import { CloudFunctionError } from './errors';
import { asRecord } from './validation';
import { parseImageDocument, toImage, type Image } from './image-documents';

export type AuditAction =
  | 'saveStore'
  | 'saveBlogger'
  | 'saveVisitVideo'
  | 'setStoreStatus'
  | 'setBloggerStatus'
  | 'setVisitVideoStatus'
  | 'deleteStore'
  | 'deleteBlogger'
  | 'deleteVisitVideo'
  | 'createAdmin'
  | 'updateAdmin'
  | 'resetAdminPassword'
  | 'saveImage'
  | 'deleteImage';
export type AuditTargetType = 'store' | 'blogger' | 'visit_video' | 'admin' | 'image';

export interface AdminAuditSummary {
  id: string;
  role: 'super_admin' | 'catalog_admin';
  status: 'enabled' | 'disabled';
}

export interface StoredAuditDocument {
  _id: string;
  actorAdminId: string;
  environmentKind: EnvironmentKind;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string;
  operationId: string;
  requestId: string;
  inputHash: string;
  before: Store | Blogger | VisitVideo | AdminAuditSummary | Image | null;
  after: Store | Blogger | VisitVideo | AdminAuditSummary | Image | null;
  createdAt: number;
}

function invalidDocument(field: string): never {
  throw new CloudFunctionError('INVALID_ARGUMENT', `审计文档字段无效：${field}`);
}

function parseText(
  record: Record<string, unknown>,
  field: string,
  maximumLength: number
): string {
  const value = record[field];
  if (typeof value !== 'string') return invalidDocument(field);
  const normalized = value.trim();
  if (!normalized || normalized.length > maximumLength) return invalidDocument(field);
  return normalized;
}

function parseHash(record: Record<string, unknown>, field: string): string {
  const value = parseText(record, field, 64);
  if (!/^[a-f0-9]{64}$/.test(value)) return invalidDocument(field);
  return value;
}

function parseEnvironmentKind(value: unknown): EnvironmentKind {
  if (value === 'test' || value === 'production') return value;
  return invalidDocument('environmentKind');
}

function parseAction(value: unknown): AuditAction {
  if (value === 'saveStore' || value === 'saveBlogger'
    || value === 'saveVisitVideo' || value === 'setStoreStatus'
    || value === 'setBloggerStatus' || value === 'setVisitVideoStatus'
    || value === 'deleteStore' || value === 'deleteBlogger' || value === 'deleteVisitVideo'
    || value === 'createAdmin' || value === 'updateAdmin' || value === 'resetAdminPassword'
    || value === 'saveImage' || value === 'deleteImage') {
    return value;
  }
  return invalidDocument('action');
}

function parseTargetType(value: unknown): AuditTargetType {
  if (value === 'store' || value === 'blogger' || value === 'visit_video' || value === 'admin' || value === 'image') {
    return value;
  }
  return invalidDocument('targetType');
}

function toStore(document: ReturnType<typeof parseStoreDocument>): Store {
  const { _id, searchText, ...value } = document;
  void searchText;
  return { id: _id, ...value };
}

function toBlogger(document: ReturnType<typeof parseBloggerDocument>): Blogger {
  const { _id, searchText, ...value } = document;
  void searchText;
  return { id: _id, ...value };
}

function parseStore(value: unknown): Store {
  const record = asRecord(value, '审计门店');
  const id = parseText(record, 'id', 100);
  return toStore(parseStoreDocument({
    ...record,
    _id: id,
    searchText: toStoredStoreDocument(record as unknown as Store).searchText
  }));
}

function parseBlogger(value: unknown): Blogger {
  const record = asRecord(value, '审计博主');
  const id = parseText(record, 'id', 100);
  return toBlogger(parseBloggerDocument({
    ...record,
    _id: id,
    searchText: toStoredBloggerDocument(record as unknown as Blogger).searchText
  }));
}

function parseVisitVideo(value: unknown): VisitVideo {
  const record = asRecord(value, '审计探店视频');
  const id = parseText(record, 'id', 100);
  const { _id, ...video } = parseVisitVideoDocument({
    ...toStoredVisitVideoDocument(record as unknown as VisitVideo),
    _id: id
  });
  return { id: _id, ...video };
}

function parseImage(value: unknown): Image {
  const record = asRecord(value, '审计图片');
  const id = parseText(record, 'id', 100);
  return toImage(parseImageDocument({ ...record, _id: id }));
}

function parseAdminSummary(value: unknown): AdminAuditSummary {
  const record = asRecord(value, '审计管理员');
  const role = record.role;
  if (role !== 'super_admin' && role !== 'catalog_admin') return invalidDocument('role');
  const status = record.status;
  if (status !== 'enabled' && status !== 'disabled') return invalidDocument('status');
  return { id: parseText(record, 'id', 100), role, status };
}

function parseTarget(
  value: unknown,
  targetType: AuditTargetType
): Store | Blogger | VisitVideo | AdminAuditSummary | Image {
  if (targetType === 'store') return parseStore(value);
  if (targetType === 'blogger') return parseBlogger(value);
  if (targetType === 'visit_video') return parseVisitVideo(value);
  if (targetType === 'image') return parseImage(value);
  return parseAdminSummary(value);
}

export function parseAuditDocument(value: unknown): StoredAuditDocument {
  const record = asRecord(value, '审计文档');
  const targetType = parseTargetType(record.targetType);
  const action = parseAction(record.action);
  const actionTargetType = action === 'saveStore' || action === 'setStoreStatus' || action === 'deleteStore'
    ? 'store'
    : action === 'saveBlogger' || action === 'setBloggerStatus' || action === 'deleteBlogger'
      ? 'blogger'
      : action === 'createAdmin' || action === 'updateAdmin' || action === 'resetAdminPassword'
        ? 'admin'
        : action === 'saveImage' || action === 'deleteImage'
          ? 'image'
          : 'visit_video';
  if (targetType !== actionTargetType) return invalidDocument('targetType');
  const targetId = parseText(record, 'targetId', 100);
  const before = record.before === null ? null : parseTarget(record.before, targetType);
  const after = record.after === null ? null : parseTarget(record.after, targetType);
  if (before !== null && before.id !== targetId) return invalidDocument('before.id');
  if (after !== null && after.id !== targetId) return invalidDocument('after.id');
  const createdAt = record.createdAt;
  if (typeof createdAt !== 'number' || !Number.isSafeInteger(createdAt) || createdAt < 0) {
    return invalidDocument('createdAt');
  }

  return {
    _id: parseHash(record, '_id'),
    actorAdminId: parseHash(record, 'actorAdminId'),
    environmentKind: parseEnvironmentKind(record.environmentKind),
    action,
    targetType,
    targetId,
    operationId: parseText(record, 'operationId', 100),
    requestId: parseText(record, 'requestId', 100),
    inputHash: parseHash(record, 'inputHash'),
    before,
    after,
    createdAt
  };
}

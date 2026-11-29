import type { AdminRole, AdminStatus, StoredAdminIdentity } from './admin-types';
import { CloudFunctionError } from './errors';
import { asRecord } from './validation';

export interface StoredAdminDocument {
  _id: string;
  role: AdminRole;
  status: AdminStatus;
  identity?: StoredAdminIdentity;
  createdByAdminId: string;
  createdAt: number;
  updatedAt: number;
}

function invalidDocument(field: string): never {
  throw new CloudFunctionError('INVALID_ARGUMENT', `管理员文档字段无效：${field}`);
}

function parseText(record: Record<string, unknown>, field: string): string {
  const value = record[field];
  if (typeof value !== 'string') {
    return invalidDocument(field);
  }
  const normalized = value.trim();
  if (!normalized || normalized.length > 100) {
    return invalidDocument(field);
  }
  return normalized;
}

function parseTimestamp(record: Record<string, unknown>, field: string): number {
  const value = record[field];
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    return invalidDocument(field);
  }
  return value;
}

function parseAdminRole(record: Record<string, unknown>): AdminRole {
  const role = record.role;
  if (role === 'super_admin' || role === 'catalog_admin') {
    return role;
  }
  return invalidDocument('role');
}

function parseAdminStatus(record: Record<string, unknown>): AdminStatus {
  const status = record.status;
  if (status === 'enabled' || status === 'disabled') {
    return status;
  }
  return invalidDocument('status');
}

function parseStoredAdminIdentity(value: unknown): StoredAdminIdentity | undefined {
  if (value === undefined) return undefined;
  const record = asRecord(value, '管理员身份');
  const kind = record.kind;
  if (kind === 'web') {
    if (Object.keys(record).some((key) => key !== 'kind' && key !== 'uid')) {
      return invalidDocument('identity');
    }
    return { kind: 'web', uid: parseText(record, 'uid') };
  }
  if (kind === 'wx') {
    if (Object.keys(record).some((key) => key !== 'kind')) {
      return invalidDocument('identity');
    }
    return { kind: 'wx' };
  }
  return invalidDocument('identity.kind');
}

export function parseAdminDocument(value: unknown): StoredAdminDocument {
  const record = asRecord(value, '管理员文档');
  const createdAt = parseTimestamp(record, 'createdAt');
  const updatedAt = parseTimestamp(record, 'updatedAt');
  if (createdAt > updatedAt) {
    return invalidDocument('updatedAt');
  }

  return {
    _id: parseText(record, '_id'),
    role: parseAdminRole(record),
    status: parseAdminStatus(record),
    ...(record.identity === undefined
      ? {}
      : { identity: parseStoredAdminIdentity(record.identity) }),
    createdByAdminId: parseText(record, 'createdByAdminId'),
    createdAt,
    updatedAt
  };
}

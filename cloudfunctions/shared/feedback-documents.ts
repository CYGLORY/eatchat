import type {
  StoreFeedback,
  StoreFeedbackStatus,
  StoreFeedbackType
} from '../../miniprogram/models/feedback';
import { CloudFunctionError } from './errors';

export const STORE_FEEDBACK_TYPES: readonly StoreFeedbackType[] = [
  'address',
  'hours',
  'closed',
  'mismatch',
  'other'
];

export const STORE_FEEDBACK_STATUSES: readonly StoreFeedbackStatus[] = [
  'pending',
  'resolved',
  'rejected'
];

/** 存储形态：id 使用 _id，额外保存提交者哈希用于限流与追溯（不对外返回）。 */
export interface StoredStoreFeedbackDocument {
  _id: string;
  storeId: string;
  storeName: string;
  type: StoreFeedbackType;
  description: string;
  imagePaths: string[];
  ownerIdHash: string;
  status: StoreFeedbackStatus;
  createdAt: number;
  updatedAt: number;
  handledAt?: number;
  handleNote?: string;
  handledByAdminId?: string;
}

function invalidDocument(field: string): never {
  throw new CloudFunctionError('INVALID_ARGUMENT', `反馈文档字段无效：${field}`);
}

function parseText(
  record: Record<string, unknown>,
  field: string,
  maximumLength: number,
  allowEmpty = false
): string {
  const value = record[field];
  if (typeof value !== 'string') return invalidDocument(field);
  const normalized = value.trim();
  if ((!allowEmpty && !normalized) || normalized.length > maximumLength) return invalidDocument(field);
  return normalized;
}

function parseTimestamp(record: Record<string, unknown>, field: string): number {
  const value = record[field];
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    return invalidDocument(field);
  }
  return value;
}

function parseTextField(record: Record<string, unknown>, field: string, maximumLength: number): string {
  const value = record[field];
  if (typeof value !== 'string') return invalidDocument(field);
  const normalized = value.trim();
  if (!normalized || normalized.length > maximumLength) return invalidDocument(field);
  return normalized;
}

function parseImagePaths(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 3) return invalidDocument('imagePaths');
  const paths = value.map((item) => {
    if (typeof item !== 'string') return invalidDocument('imagePaths');
    const normalized = item.trim();
    if (!normalized || normalized.length > 500) return invalidDocument('imagePaths');
    return normalized;
  });
  if (new Set(paths).size !== paths.length) return invalidDocument('imagePaths');
  return paths;
}

export function parseStoreFeedbackDocument(value: unknown): StoredStoreFeedbackDocument {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return invalidDocument('document');
  }
  const record = value as Record<string, unknown>;
  const id = parseTextField(record, '_id', 100);
  const type = record.type;
  if (!STORE_FEEDBACK_TYPES.includes(type as StoreFeedbackType)) return invalidDocument('type');
  const status = record.status;
  if (!STORE_FEEDBACK_STATUSES.includes(status as StoreFeedbackStatus)) return invalidDocument('status');

  const document: StoredStoreFeedbackDocument = {
    _id: id,
    storeId: parseTextField(record, 'storeId', 100),
    storeName: parseTextField(record, 'storeName', 120),
    type: type as StoreFeedbackType,
    description: parseText(record, 'description', 500),
    imagePaths: parseImagePaths(record.imagePaths),
    ownerIdHash: parseTextField(record, 'ownerIdHash', 100),
    status: status as StoreFeedbackStatus,
    createdAt: parseTimestamp(record, 'createdAt'),
    updatedAt: parseTimestamp(record, 'updatedAt')
  };
  if (record.handledAt !== undefined) document.handledAt = parseTimestamp(record, 'handledAt');
  if (record.handleNote !== undefined) document.handleNote = parseText(record, 'handleNote', 300, true);
  if (record.handledByAdminId !== undefined) {
    document.handledByAdminId = parseTextField(record, 'handledByAdminId', 100);
  }
  return document;
}

/** 转换为对外返回的反馈记录（移除提交者哈希等敏感字段）。 */
export function toStoreFeedback(value: StoredStoreFeedbackDocument): StoreFeedback {
  return {
    id: value._id,
    storeId: value.storeId,
    storeName: value.storeName,
    type: value.type,
    description: value.description,
    imagePaths: value.imagePaths,
    status: value.status,
    createdAt: value.createdAt,
    ...(value.handledAt === undefined ? {} : { handledAt: value.handledAt }),
    ...(value.handleNote === undefined ? {} : { handleNote: value.handleNote })
  };
}

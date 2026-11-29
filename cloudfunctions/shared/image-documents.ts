import type { Image as ImageModel, ImageAssociationType, ImageDirectory, ImageStatus } from '../../miniprogram/models/image';
import { CloudFunctionError } from './errors';
import { asRecord } from './validation';

export type { Image, ImageAssociationType, ImageDirectory, ImageStatus } from '../../miniprogram/models/image';

export interface StoredImageDocument extends Omit<ImageModel, 'id'> {
  _id: string;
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

function invalidDocument(field: string): never {
  throw new CloudFunctionError('INVALID_ARGUMENT', `图片文档字段无效：${field}`);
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

function optionalText(record: Record<string, unknown>, field: string, maximumLength: number): string | null {
  const value = record[field];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    return invalidDocument(field);
  }
  const normalized = value.trim();
  if (normalized.length > maximumLength) {
    return invalidDocument(field);
  }
  return normalized || null;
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

function parseImageAssociationType(value: unknown): ImageAssociationType | null {
  if (value === null || value === undefined) return null;
  if (value === 'blogger' || value === 'video' || value === 'store') return value;
  return invalidDocument('associationType');
}

function parseImageDirectory(value: unknown): ImageDirectory {
  if (value === 'stores' || value === 'bloggers' || value === 'videos') return value;
  return invalidDocument('directory');
}

function parseImageStatus(value: unknown): ImageStatus {
  if (value === 'draft' || value === 'published' || value === 'offline') return value;
  return invalidDocument('status');
}

export function parseImageDocument(value: unknown): StoredImageDocument {
  const record = asRecord(value, '图片');
  const id = parseText(record, '_id', 1, 100);
  const associationType = parseImageAssociationType(record.associationType);
  const associationId = optionalText(record, 'associationId', 100);
  if (associationType !== null && associationId === null) {
    return invalidDocument('associationId');
  }
  if (associationType === null && associationId !== null) {
    return invalidDocument('associationId');
  }
  return {
    _id: id,
    fileId: parseText(record, 'fileId', 1, 500),
    directory: parseImageDirectory(record.directory),
    title: parseText(record, 'title', 1, 200),
    associationType,
    associationId,
    status: parseImageStatus(record.status),
    revision: parseRevision(record),
    createdAt: parseTimestamp(record, 'createdAt'),
    updatedAt: parseTimestamp(record, 'updatedAt')
  };
}

export function toImage(document: StoredImageDocument): ImageModel {
  const { _id, ...image } = document;
  return { id: _id, ...image };
}

export function toStoredImageDocument(image: ImageModel): StoredImageDocument {
  const { id, ...stored } = image;
  return { _id: id, ...stored };
}

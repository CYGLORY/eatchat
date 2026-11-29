import { createHash } from 'node:crypto';
import type { EnvironmentKind } from '../../miniprogram/models/environment';
import { DATABASE_SCHEMA, SCHEMA_VERSION } from './database-schema';
import { CloudFunctionError } from './errors';
import { asRecord } from './validation';

export interface SystemEnvironmentMeta {
  _id: 'environment';
  kind: EnvironmentKind;
  schemaVersion: number;
  updatedAt: number;
}

export interface SystemMigrationRecord {
  _id: `migration:${number}`;
  version: number;
  manifestHash: string;
  environmentKind: EnvironmentKind;
  executedByAdminId: string;
  createdAt: number;
}

function normalizedSchemaManifest(): string {
  return JSON.stringify({
    schemaVersion: SCHEMA_VERSION,
    collections: DATABASE_SCHEMA.collections.map((collection) => collection.name),
    indexes: DATABASE_SCHEMA.indexes.map((index) => ({
      collection: index.collection,
      name: index.name,
      fields: index.fields
    }))
  });
}

export const DATABASE_MANIFEST_HASH = createHash('sha256')
  .update(normalizedSchemaManifest(), 'utf8')
  .digest('hex');

function invalidDocument(field: string): never {
  throw new CloudFunctionError('INVALID_ARGUMENT', `系统文档字段无效：${field}`);
}

function parseTimestamp(record: Record<string, unknown>, field: string): number {
  const value = record[field];
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    return invalidDocument(field);
  }
  return value;
}

function parsePositiveInteger(record: Record<string, unknown>, field: string): number {
  const value = record[field];
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    return invalidDocument(field);
  }
  return value;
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

function parseEnvironmentKind(value: unknown, field: string): EnvironmentKind {
  if (value === 'test' || value === 'production') {
    return value;
  }
  return invalidDocument(field);
}

function parseEnvironmentMetaVersion(
  value: unknown,
  allowedVersions: readonly number[]
): SystemEnvironmentMeta {
  const record = asRecord(value, '环境元数据');
  if (record._id !== 'environment') {
    return invalidDocument('_id');
  }
  const schemaVersion = parsePositiveInteger(record, 'schemaVersion');
  if (!allowedVersions.includes(schemaVersion)) {
    return invalidDocument('schemaVersion');
  }

  return {
    _id: 'environment',
    kind: parseEnvironmentKind(record.kind, 'kind'),
    schemaVersion,
    updatedAt: parseTimestamp(record, 'updatedAt')
  };
}

export function parseSystemEnvironmentMeta(value: unknown): SystemEnvironmentMeta {
  return parseEnvironmentMetaVersion(value, [SCHEMA_VERSION]);
}

export function parseMigratableSystemEnvironmentMeta(value: unknown): SystemEnvironmentMeta {
  return parseEnvironmentMetaVersion(value, [2, SCHEMA_VERSION]);
}

export function parseSystemMigrationRecord(value: unknown): SystemMigrationRecord {
  const record = asRecord(value, '迁移记录');
  const id = parseText(record, '_id');
  const idMatch = /^migration:([1-9]\d*)$/.exec(id);
  if (!idMatch) {
    return invalidDocument('_id');
  }

  const version = parsePositiveInteger(record, 'version');
  if (id !== `migration:${version}`) {
    return invalidDocument('_id');
  }

  const manifestHash = parseText(record, 'manifestHash');
  if (!/^[a-f0-9]{64}$/.test(manifestHash) || manifestHash !== DATABASE_MANIFEST_HASH) {
    return invalidDocument('manifestHash');
  }

  return {
    _id: `migration:${version}`,
    version,
    manifestHash: DATABASE_MANIFEST_HASH,
    environmentKind: parseEnvironmentKind(record.environmentKind, 'environmentKind'),
    executedByAdminId: parseText(record, 'executedByAdminId'),
    createdAt: parseTimestamp(record, 'createdAt')
  };
}

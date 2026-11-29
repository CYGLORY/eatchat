import type { EnvironmentKind, IndexManifest } from './database-schema';
import { DATABASE_SCHEMA } from './database-schema';
import { CloudFunctionError } from './errors';

export const LOGICAL_COLLECTION_NAMES = [
  'stores',
  'bloggers',
  'favorites',
  'users',
  'admins',
  'audit_logs',
  'system_meta',
  'visit_videos',
  'images',
  'store_feedback',
  'followers'
] as const;

export type LogicalCollectionName = typeof LOGICAL_COLLECTION_NAMES[number];

export interface CollectionNamespace {
  readonly kind: EnvironmentKind;
  collection(name: LogicalCollectionName): string;
}

function isLogicalCollectionName(value: string): value is LogicalCollectionName {
  return LOGICAL_COLLECTION_NAMES.includes(value as LogicalCollectionName);
}

export function createCollectionNamespace(kind: EnvironmentKind): CollectionNamespace {
  if (kind !== 'production' && kind !== 'test') {
    throw new CloudFunctionError('UNAVAILABLE', '云端环境配置无效');
  }

  const prefix = kind === 'test' ? 'test_' : '';
  return {
    kind,
    collection(name) {
      if (!isLogicalCollectionName(name)) {
        throw new CloudFunctionError('INVALID_ARGUMENT', '数据集合配置无效');
      }
      return `${prefix}${name}`;
    }
  };
}

export function schemaForEnvironment(kind: EnvironmentKind): {
  collections: Array<{ name: string }>;
  indexes: IndexManifest[];
} {
  const namespace = createCollectionNamespace(kind);
  return {
    collections: DATABASE_SCHEMA.collections.map((item) => ({
      name: namespace.collection(item.name)
    })),
    indexes: DATABASE_SCHEMA.indexes.map((index) => ({
      collection: namespace.collection(index.collection as LogicalCollectionName),
      name: index.name,
      fields: index.fields.map(([field, direction]) => [field, direction]) as IndexManifest['fields']
    }))
  };
}

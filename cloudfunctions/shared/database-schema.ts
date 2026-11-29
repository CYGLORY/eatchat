export const SCHEMA_VERSION = 3;

export type { EnvironmentKind } from '../../miniprogram/models/environment';

export type IndexDirection = 'asc' | 'desc';

export interface IndexManifest {
  collection: string;
  name: string;
  fields: Array<[string, IndexDirection]>;
}

export const DATABASE_SCHEMA = {
  collections: [
    { name: 'stores' },
    { name: 'bloggers' },
    { name: 'favorites' },
    { name: 'users' },
    { name: 'admins' },
    { name: 'audit_logs' },
    { name: 'system_meta' },
    { name: 'visit_videos' },
    { name: 'images' },
    { name: 'store_feedback' },
    { name: 'followers' }
  ],
  indexes: [
    { collection: 'stores', name: 'status_updated', fields: [['status', 'asc'], ['updatedAt', 'desc']] },
    { collection: 'stores', name: 'status_city_updated', fields: [['status', 'asc'], ['cityName', 'asc'], ['updatedAt', 'desc']] },
    { collection: 'stores', name: 'status_local_updated', fields: [['status', 'asc'], ['isLocalSpecialty', 'asc'], ['updatedAt', 'desc']] },
    { collection: 'bloggers', name: 'status_updated', fields: [['status', 'asc'], ['updatedAt', 'desc']] },
    { collection: 'favorites', name: 'owner_created', fields: [['ownerId', 'asc'], ['createdAt', 'desc']] },
    { collection: 'admins', name: 'status_role', fields: [['status', 'asc'], ['role', 'asc']] },
    { collection: 'audit_logs', name: 'created', fields: [['createdAt', 'desc']] },
    { collection: 'audit_logs', name: 'actor_created', fields: [['actorAdminId', 'asc'], ['createdAt', 'desc']] },
    { collection: 'audit_logs', name: 'target_created', fields: [['targetType', 'asc'], ['targetId', 'asc'], ['createdAt', 'desc']] },
    { collection: 'visit_videos', name: 'status_updated', fields: [['status', 'asc'], ['updatedAt', 'desc']] },
    { collection: 'visit_videos', name: 'blogger_status_updated', fields: [['bloggerId', 'asc'], ['status', 'asc'], ['updatedAt', 'desc']] },
    { collection: 'images', name: 'directory_updated', fields: [['directory', 'asc'], ['updatedAt', 'desc']] },
    { collection: 'images', name: 'association', fields: [['associationType', 'asc'], ['associationId', 'asc'], ['updatedAt', 'desc']] },
    { collection: 'store_feedback', name: 'status_created', fields: [['status', 'asc'], ['createdAt', 'desc']] },
    { collection: 'store_feedback', name: 'store_created', fields: [['storeId', 'asc'], ['createdAt', 'desc']] },
    { collection: 'store_feedback', name: 'owner_created', fields: [['ownerIdHash', 'asc'], ['createdAt', 'desc']] },
    { collection: 'store_feedback', name: 'owner_handled', fields: [['ownerIdHash', 'asc'], ['handledAt', 'desc']] },
    { collection: 'followers', name: 'owner_created', fields: [['ownerId', 'asc'], ['createdAt', 'desc']] }
  ] satisfies IndexManifest[]
} as const;

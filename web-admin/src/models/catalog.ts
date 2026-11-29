/** 目录状态（对齐 miniprogram/models/catalog.ts） */
export type CatalogStatus = 'draft' | 'published' | 'offline';

/** 环境类型 */
export type EnvironmentKind = 'test' | 'production';

/** 管理员角色 */
export type AdminRole = 'super_admin' | 'catalog_admin';

/** 错误码（对齐 openapi.yaml ErrorCode） */
export type ErrorCode =
  | 'INVALID_ARGUMENT'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'UNAVAILABLE'
  | 'INTERNAL';

/** 目标实体类型（审计用） */
export type TargetType = 'store' | 'blogger' | 'visit_video' | 'admin';

/** 导入实体类型 */
export type ImportType = 'blogger' | 'store';

export const STATUS_LABEL: Record<CatalogStatus, string> = {
  draft: '待审核',
  published: '已发布',
  offline: '已下线'
};

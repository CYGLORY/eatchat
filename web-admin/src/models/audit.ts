import type { EnvironmentKind, TargetType } from './catalog';

/** 审计条目（对齐 openapi AdminAuditItem；扩展可选字段以支撑展开对照） */
export interface AuditItem {
  id: string;
  action: string;
  targetType: TargetType;
  targetId: string;
  environmentKind: EnvironmentKind;
  createdAt: number;
  /** 以下字段为审计详情扩展：后端返回时用于操作人/前后值对照展示 */
  actorAdminId?: string;
  actorName?: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  operationId?: string;
}

/** 审计查询（对齐 openapi AdminAuditQuery） */
export interface AuditQuery {
  page: number;
  pageSize: number;
  targetType?: TargetType;
  targetId?: string;
}

/** 审计分页响应 */
export interface AuditPage {
  items: AuditItem[];
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export const AUDIT_ACTION_LABEL: Record<string, string> = {
  saveStore: '编辑门店',
  saveBlogger: '编辑博主',
  saveVisitVideo: '编辑视频',
  setStoreStatus: '门店状态',
  setBloggerStatus: '博主状态',
  setVisitVideoStatus: '视频状态',
  createAdmin: '创建管理员'
};

export const AUDIT_TARGET_LABEL: Record<TargetType, string> = {
  store: '门店',
  blogger: '博主',
  visit_video: '视频',
  admin: '管理员'
};

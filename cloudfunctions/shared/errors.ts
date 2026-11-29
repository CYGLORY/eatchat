export type CloudErrorCode =
  | 'INVALID_ARGUMENT'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  /** 触发了服务端配额限制（如资料每月修改次数用尽）。 */
  | 'QUOTA_EXCEEDED'
  | 'UNAVAILABLE'
  | 'INTERNAL';
export class CloudFunctionError extends Error {
  constructor(readonly code: CloudErrorCode, message: string) { super(message); this.name = 'CloudFunctionError'; }
}

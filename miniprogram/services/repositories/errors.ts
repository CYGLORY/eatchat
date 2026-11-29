export type RepositoryErrorCode =
  | 'NOT_FOUND'
  | 'INVALID_DATA'
  | 'STORAGE'
  | 'PERMISSION'
  | 'CONFLICT'
  /** 触发了服务端配额限制（如资料每月修改次数用尽），message 可直接展示给用户。 */
  | 'QUOTA_EXCEEDED'
  | 'UNAVAILABLE';

export class RepositoryError extends Error {
  constructor(
    readonly code: RepositoryErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'RepositoryError';
  }
}

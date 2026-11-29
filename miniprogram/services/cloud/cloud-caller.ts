import { getCurrentEnvironment } from '../../config/environment';
import { RepositoryError, type RepositoryErrorCode } from '../repositories/errors';
import { isCloudEnvelope } from './cloud-envelope';

export type CloudCallAdapter = (name: string, data: Record<string, unknown>) => Promise<unknown>;

const CANONICAL_CLOUD_FUNCTIONS = [
  'catalog',
  'favorites',
  'follows',
  'profile',
  'feedback',
  'database-bootstrap',
  'seed-dev-data'
] as const;

export function resolveCloudFunctionName(name: string): string {
  if (!CANONICAL_CLOUD_FUNCTIONS.includes(name as typeof CANONICAL_CLOUD_FUNCTIONS[number])) {
    throw new RepositoryError('INVALID_DATA', '云端函数配置无效');
  }
  return name;
}

const defaultAdapter: CloudCallAdapter = async (name, data) => {
  const environment = getCurrentEnvironment();
  if (environment.environmentKind === 'test') {
    throw new RepositoryError('UNAVAILABLE', '体验版云端服务已停用');
  }
  if (environment.cloudEnvId === null) {
    throw new RepositoryError('UNAVAILABLE', '云端服务暂时不可用，请重试');
  }
  const cloudEnvId = environment.cloudEnvId;
  const functionName = resolveCloudFunctionName(name);
  if (!wx.cloud) throw new Error('cloud unavailable');
  return new Promise((resolve, reject) => {
    wx.cloud.callFunction({
      name: functionName,
      data,
      config: { env: cloudEnvId },
      success: (result) => resolve(result.result),
      fail: reject
    });
  });
};

function mappedCode(code: string): RepositoryErrorCode {
  if (code === 'NOT_FOUND') return 'NOT_FOUND';
  if (code === 'INVALID_ARGUMENT') return 'INVALID_DATA';
  if (code === 'UNAUTHENTICATED' || code === 'FORBIDDEN') return 'PERMISSION';
  if (code === 'CONFLICT') return 'CONFLICT';
  // 配额类错误单独保留，页面才能把服务端的说明（如"本月次数已用完"）展示出来
  if (code === 'QUOTA_EXCEEDED') return 'QUOTA_EXCEEDED';
  return 'UNAVAILABLE';
}

export class CloudCaller {
  constructor(private readonly callFunction: CloudCallAdapter = defaultAdapter) {}

  async call<TRequest extends Record<string, unknown>, TResponse>(name: string, data: TRequest): Promise<TResponse> {
    let result: unknown;
    try {
      result = await this.callFunction(name, data);
    } catch (error) {
      if (error instanceof RepositoryError) throw error;
      throw new RepositoryError('UNAVAILABLE', '云端服务暂时不可用，请重试');
    }
    if (!isCloudEnvelope(result)) {
      throw new RepositoryError('INVALID_DATA', '云端返回数据格式异常');
    }
    if (result.ok) return result.data as TResponse;
    if (!result.error || typeof result.error.code !== 'string' || typeof result.error.message !== 'string') {
      throw new RepositoryError('INVALID_DATA', '云端返回数据格式异常');
    }
    throw new RepositoryError(mappedCode(result.error.code), result.error.message || '云端服务暂时不可用，请重试');
  }
}

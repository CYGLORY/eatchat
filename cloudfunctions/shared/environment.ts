import type { EnvironmentKind } from './database-schema';
import { CloudFunctionError } from './errors';

export function readEnvironmentKind(value: string | undefined): EnvironmentKind {
  if (value === 'test' || value === 'production') return value;
  throw new CloudFunctionError('UNAVAILABLE', '云端环境配置无效');
}

export function requireEnvironment(configured: EnvironmentKind, stored: EnvironmentKind): void {
  if (configured !== stored) {
    throw new CloudFunctionError('FORBIDDEN', '云端环境标识不一致');
  }
}

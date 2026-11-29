import { createHash } from 'node:crypto';
import { CloudFunctionError } from './errors';

export function requireOpenId(value: string | undefined): string {
  if (!value) {
    throw new CloudFunctionError('UNAUTHENTICATED', '无法确认用户身份');
  }
  return value;
}

export function hashOpenId(openId: string): string {
  return createHash('sha256').update(openId).digest('hex');
}

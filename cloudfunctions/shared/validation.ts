import { CloudFunctionError } from './errors';

function invalidArgument(message: string): never {
  throw new CloudFunctionError('INVALID_ARGUMENT', message);
}

export function asRecord(value: unknown, label = '请求'): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalidArgument(`${label}格式无效`);
  return value as Record<string, unknown>;
}

export function requiredAction(value: unknown): string {
  return requiredText(value, 50, '操作类型无效');
}

export function optionalText(value: unknown, maxLength: number): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') invalidArgument('文本参数无效');
  const normalized = value.trim();
  if (normalized.length > maxLength) invalidArgument('文本参数无效');
  return normalized;
}

export function requiredText(value: unknown, maxLength: number, message = '文本参数无效'): string {
  const normalized = optionalText(value, maxLength);
  if (!normalized) invalidArgument(message);
  return normalized;
}

export function requiredNumber(value: unknown, minimum: number, maximum: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum || value > maximum) {
    invalidArgument('数值参数无效');
  }
  return value;
}

export function requiredInteger(value: unknown, minimum: number, maximum: number): number {
  const number = requiredNumber(value, minimum, maximum);
  if (!Number.isSafeInteger(number)) invalidArgument('整数参数无效');
  return number;
}

export function requiredStringArray(value: unknown, maximumItems: number, maximumItemLength: number): string[] {
  if (!Array.isArray(value) || value.length > maximumItems) invalidArgument('文本数组参数无效');
  return value.map((item) => requiredText(item, maximumItemLength, '文本数组参数无效'));
}

export function requiredId(value: unknown): string {
  const id = requiredText(value, 100, '内容标识无效');
  if (!/^[a-z0-9-]+$/i.test(id)) invalidArgument('内容标识无效');
  return id;
}

export function pageSize(value: unknown): number {
  if (value === undefined) return 20;
  if (typeof value !== 'number' || !Number.isFinite(value)) invalidArgument('分页参数无效');
  return Math.min(20, Math.max(1, Math.floor(value)));
}

export function pageNumber(value: unknown): number {
  if (value === undefined) return 1;
  if (typeof value !== 'number' || !Number.isFinite(value)) invalidArgument('分页参数无效');
  return Math.max(1, Math.floor(value));
}

export function allowedValue<T extends string>(value: unknown, allowed: readonly T[]): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) invalidArgument('枚举参数无效');
  return value as T;
}

export function allowedSort<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  if (value === undefined) return fallback;
  return allowedValue(value, allowed);
}

export function optionalBoolean(value: unknown): boolean | undefined {
  if (value === undefined) return undefined;
  return exactBoolean(value);
}

export function exactBoolean(value: unknown): boolean {
  if (typeof value !== 'boolean') invalidArgument('布尔参数无效');
  return value;
}

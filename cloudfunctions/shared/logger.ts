import type { CloudErrorCode } from './errors';
import { hashOpenId } from './identity';

const cloudErrorCodes = new Set<CloudErrorCode>([
  'INVALID_ARGUMENT',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'UNAVAILABLE',
  'INTERNAL'
]);

export interface SafeLogEvent {
  requestId: string;
  functionName: string;
  action: string;
  targetId?: string;
  result: 'ok' | 'error';
  errorCode?: CloudErrorCode;
  durationMs: number;
}

export interface SafeLogger {
  write(event: unknown): void;
}

function isCloudErrorCode(value: unknown): value is CloudErrorCode {
  return typeof value === 'string' && cloudErrorCodes.has(value as CloudErrorCode);
}

function readRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function readOwnValue(record: Record<string, unknown>, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(record, key);
  return descriptor && 'value' in descriptor ? descriptor.value : undefined;
}

function readResult(value: unknown): 'ok' | 'error' | undefined {
  return value === 'ok' || value === 'error' ? value : undefined;
}

export const consoleSafeLogger: SafeLogger = {
  write(event) {
    const record = readRecord(event);
    const output: {
      requestId?: string;
      functionName?: string;
      action?: string;
      result?: 'ok' | 'error';
      durationMs?: number;
      targetIdHash?: string;
      errorCode?: CloudErrorCode;
    } = {};

    if (!record) {
      console.info(JSON.stringify(output));
      return;
    }

    const requestId = readOwnValue(record, 'requestId');
    const functionName = readOwnValue(record, 'functionName');
    const action = readOwnValue(record, 'action');
    const result = readResult(readOwnValue(record, 'result'));
    const durationMs = readOwnValue(record, 'durationMs');
    const targetId = readOwnValue(record, 'targetId');
    const errorCode = readOwnValue(record, 'errorCode');

    if (typeof requestId === 'string') output.requestId = requestId;
    if (typeof functionName === 'string') output.functionName = functionName;
    if (typeof action === 'string') output.action = action;
    if (result) output.result = result;
    if (typeof durationMs === 'number' && Number.isFinite(durationMs)) output.durationMs = durationMs;
    if (typeof targetId === 'string' && targetId) output.targetIdHash = hashOpenId(targetId);
    if (isCloudErrorCode(errorCode)) output.errorCode = errorCode;

    console.info(JSON.stringify(output));
  }
};

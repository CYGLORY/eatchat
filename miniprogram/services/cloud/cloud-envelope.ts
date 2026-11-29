export interface CloudErrorPayload { code: string; message: string; }
export interface CloudEnvelope<T> {
  ok: boolean;
  data: T | null;
  error: CloudErrorPayload | null;
  requestId: string;
}

export function isCloudEnvelope(value: unknown): value is CloudEnvelope<unknown> {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<CloudEnvelope<unknown>>;
  return typeof item.ok === 'boolean' && typeof item.requestId === 'string' && item.requestId.length > 0 && 'data' in item && 'error' in item;
}

import { CloudFunctionError, type CloudErrorCode } from './errors';

export interface CloudEnvelope<T> {
  ok: boolean;
  data: T | null;
  error: { code: CloudErrorCode; message: string } | null;
  requestId: string;
}
export const okEnvelope = <T>(data: T, requestId: string): CloudEnvelope<T> => ({ ok: true, data, error: null, requestId });
export const errorEnvelope = (error: CloudFunctionError, requestId: string): CloudEnvelope<never> => ({ ok: false, data: null, error: { code: error.code, message: error.message }, requestId });
export async function handleEnvelope<T>(requestId: string, work: () => Promise<T>): Promise<CloudEnvelope<T>> {
  try { return okEnvelope(await work(), requestId); }
  catch (error) { return errorEnvelope(error instanceof CloudFunctionError ? error : new CloudFunctionError('INTERNAL', '服务暂时不可用'), requestId); }
}

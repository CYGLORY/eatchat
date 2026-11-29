import { randomUUID } from 'node:crypto';
import {
  parseStoreFeedbackDocument,
  type StoredStoreFeedbackDocument
} from '../../shared/feedback-documents';
import { CloudFunctionError } from '../../shared/errors';
import { handleEnvelope, type CloudEnvelope } from '../../shared/envelope';
import { hashOpenId, requireOpenId } from '../../shared/identity';
import type { CloudFunctionContext } from '../../shared/types';
import {
  allowedValue,
  asRecord,
  requiredAction,
  requiredId,
  requiredStringArray,
  requiredText
} from '../../shared/validation';
import type { StoreFeedbackDataSource } from './feedback-data-source';

const FEEDBACK_TYPES = ['address', 'hours', 'closed', 'mismatch', 'other'] as const;

function rejectClientOwnership(input: Record<string, unknown>): void {
  if (Object.prototype.hasOwnProperty.call(input, 'ownerIdHash')
    || Object.prototype.hasOwnProperty.call(input, 'openId')
    || Object.prototype.hasOwnProperty.call(input, 'ownerId')) {
    throw new CloudFunctionError('INVALID_ARGUMENT', '所有者字段不允许由客户端提供');
  }
}

async function useDataSource<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof CloudFunctionError) throw error;
    throw new CloudFunctionError('UNAVAILABLE', '反馈服务暂时不可用');
  }
}

function feedbackId(ownerIdHash: string, storeId: string): string {
  return `${ownerIdHash.slice(0, 8)}-${storeId.slice(-12)}-${randomUUID()}`.slice(0, 100);
}

function optionalTimestamp(value: unknown): number {
  if (value === undefined || value === null) return 0;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new CloudFunctionError('INVALID_ARGUMENT', '时间参数无效');
  }
  return value;
}

export function handleFeedback(
  event: unknown,
  context: CloudFunctionContext,
  source: StoreFeedbackDataSource
): Promise<CloudEnvelope<unknown>> {
  return handleEnvelope(context.requestId, async () => {
    const input = asRecord(event);
    rejectClientOwnership(input);
    const openId = requireOpenId(context.openId);
    const ownerIdHash = hashOpenId(openId);
    const action = requiredAction(input.action);

    if (action === 'submit') {
      const storeId = requiredId(input.storeId);
      const storeName = requiredText(input.storeName, 120, '门店名称无效');
      const type = allowedValue(input.type, FEEDBACK_TYPES);
      const description = requiredText(input.description, 500, '请填写反馈内容');
      const imagePaths = requiredStringArray(input.imagePaths ?? [], 3, 500);

      if (!await useDataSource(() => source.getPublishedStore(storeId))) {
        throw new CloudFunctionError('NOT_FOUND', '没有找到对应门店');
      }

      const now = Date.now();
      const document: StoredStoreFeedbackDocument = parseStoreFeedbackDocument({
        _id: feedbackId(ownerIdHash, storeId),
        storeId,
        storeName,
        type,
        description,
        imagePaths,
        ownerIdHash,
        status: 'pending',
        createdAt: now,
        updatedAt: now
      });
      await useDataSource(() => source.submit(document));
      return { id: document._id, status: document.status };
    }

    if (action === 'listMine') {
      return await useDataSource(() => source.listByOwnerIdHash(ownerIdHash));
    }

    if (action === 'countMine') {
      const since = optionalTimestamp(input.since);
      return await useDataSource(() => source.countByOwnerIdHash(ownerIdHash, since));
    }

    throw new CloudFunctionError('INVALID_ARGUMENT', '不支持的操作');
  });
}

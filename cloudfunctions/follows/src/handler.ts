import { CloudFunctionError } from '../../shared/errors';
import { handleEnvelope, type CloudEnvelope } from '../../shared/envelope';
import { hashOpenId, requireOpenId } from '../../shared/identity';
import type { CloudFunctionContext } from '../../shared/types';
import { asRecord, optionalBoolean, requiredAction, requiredId } from '../../shared/validation';
import type { FollowsDataSource } from './follows-data-source';

/** 关注关系不允许客户端声明归属。 */
function rejectClientOwnership(input: Record<string, unknown>): void {
  if (Object.prototype.hasOwnProperty.call(input, 'ownerId') || Object.prototype.hasOwnProperty.call(input, 'openId')) {
    throw new CloudFunctionError('INVALID_ARGUMENT', '所有者字段不允许由客户端提供');
  }
}

async function useDataSource<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch {
    throw new CloudFunctionError('UNAVAILABLE', '关注服务暂时不可用');
  }
}

export function handleFollows(
  event: unknown,
  context: CloudFunctionContext,
  source: FollowsDataSource
): Promise<CloudEnvelope<unknown>> {
  return handleEnvelope(context.requestId, async () => {
    const input = asRecord(event);
    rejectClientOwnership(input);
    const openId = requireOpenId(context.openId);
    const ownerId = hashOpenId(openId);
    const action = requiredAction(input.action);

    if (action === 'list') {
      return useDataSource(() => source.listByOwnerId(ownerId));
    }

    if (action === 'set') {
      const bloggerId = requiredId(input.bloggerId);
      const following = optionalBoolean(input.following);
      if (following === undefined) {
        throw new CloudFunctionError('INVALID_ARGUMENT', '关注状态无效');
      }
      if (!await useDataSource(() => source.getPublishedBlogger(bloggerId))) {
        throw new CloudFunctionError('NOT_FOUND', '没有找到对应博主');
      }
      await useDataSource(() => source.set(ownerId, bloggerId, following));
      return { bloggerId, following };
    }

    throw new CloudFunctionError('INVALID_ARGUMENT', '不支持的操作');
  });
}

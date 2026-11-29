import type { FavoriteEntry, FavoriteStatus } from '../../../miniprogram/models/favorite';
import { CloudFunctionError } from '../../shared/errors';
import { handleEnvelope, type CloudEnvelope } from '../../shared/envelope';
import { hashOpenId, requireOpenId } from '../../shared/identity';
import type { CloudFunctionContext } from '../../shared/types';
import {
  allowedValue,
  asRecord,
  optionalBoolean,
  requiredAction,
  requiredId
} from '../../shared/validation';
import type { FavoritesDataSource } from './favorites-data-source';

const FAVORITE_STATUSES = ['want', 'visited'] as const;

function rejectClientOwnership(input: Record<string, unknown>): void {
  if (Object.prototype.hasOwnProperty.call(input, 'ownerId') || Object.prototype.hasOwnProperty.call(input, 'openId')) {
    throw new CloudFunctionError('INVALID_ARGUMENT', '所有者字段不允许由客户端提供');
  }
}

async function useDataSource<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch {
    throw new CloudFunctionError('UNAVAILABLE', '收藏服务暂时不可用');
  }
}

/** 合并哈希与旧版 openId 收藏；同店以哈希记录为准（去重）。 */
function mergeEntries(primary: FavoriteEntry[], fallback: FavoriteEntry[]): FavoriteEntry[] {
  const statuses = new Map<string, FavoriteStatus>();
  fallback.forEach((entry) => {
    if (!statuses.has(entry.storeId)) statuses.set(entry.storeId, entry.status);
  });
  primary.forEach((entry) => statuses.set(entry.storeId, entry.status));
  return [...statuses].map(([storeId, status]) => ({ storeId, status }));
}

export function handleFavorites(
  event: unknown,
  context: CloudFunctionContext,
  source: FavoritesDataSource
): Promise<CloudEnvelope<unknown>> {
  return handleEnvelope(context.requestId, async () => {
    const input = asRecord(event);
    rejectClientOwnership(input);
    const openId = requireOpenId(context.openId);
    const ownerId = hashOpenId(openId);
    const action = requiredAction(input.action);

    if (action === 'list') {
      const [favorites, legacyFavorites] = await useDataSource(() => Promise.all([
        source.listByOwnerId(ownerId),
        source.listLegacyByOpenId(openId)
      ]));
      return mergeEntries(favorites, legacyFavorites);
    }

    if (action === 'set') {
      const storeId = requiredId(input.storeId);
      const favorite = optionalBoolean(input.favorite);
      if (favorite === undefined) {
        throw new CloudFunctionError('INVALID_ARGUMENT', '收藏状态无效');
      }
      const status: FavoriteStatus = input.status === undefined
        ? 'want'
        : allowedValue(input.status, FAVORITE_STATUSES);
      if (!await useDataSource(() => source.getPublishedStore(storeId))) {
        throw new CloudFunctionError('NOT_FOUND', '没有找到对应门店');
      }
      await useDataSource(() => source.set(ownerId, storeId, favorite, status));
      if (!favorite) {
        await useDataSource(() => source.deleteLegacyByOpenId(openId, storeId));
      }
      return { storeId, favorite, status: favorite ? status : null };
    }

    if (action === 'setStatus') {
      const storeId = requiredId(input.storeId);
      const status = allowedValue(input.status, FAVORITE_STATUSES);
      if (!await useDataSource(() => source.getPublishedStore(storeId))) {
        throw new CloudFunctionError('NOT_FOUND', '没有找到对应门店');
      }
      await useDataSource(() => source.setStatus(ownerId, storeId, status));
      return { storeId, status };
    }

    throw new CloudFunctionError('INVALID_ARGUMENT', '不支持的操作');
  });
}

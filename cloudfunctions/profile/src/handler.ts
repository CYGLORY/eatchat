import { CloudFunctionError } from '../../shared/errors';
import { handleEnvelope, type CloudEnvelope } from '../../shared/envelope';
import { hashOpenId, requireOpenId } from '../../shared/identity';
import type { CloudFunctionContext } from '../../shared/types';
import { asRecord, requiredAction } from '../../shared/validation';

export interface StoredProfile {
  nickname: string;
  avatarPath: string;
  createdAt: number;
  updatedAt: number;
  /**
   * 面向用户的显示 ID，格式 `CS` + 数字（CS01、CS02…），由服务端分配、终身不变。
   * 存储主键 `_id` 仍是 sha256(openid)，本字段只用于展示与客服识别。
   * 老记录可能暂时没有该字段（补号前），因此是可选。
   */
  displayId?: string;
  /**
   * 资料（昵称 / 头像）历史修改时间戳，**仅由服务端写入**。
   * 用于强制「每月最多修改 N 次」的配额；客户端传来的值一律忽略。
   */
  editTimestamps?: number[];
}

/** 每月允许的资料修改次数。 */
export const MONTHLY_EDIT_LIMIT = 3;
/** 最多回写多少个历史时间戳，避免文档无界增长。 */
const EDIT_TIMESTAMPS_RETENTION = 60;

/** 与运行环境时区无关地取该时间戳所在自然月的起点（UTC 口径）。 */
export function monthStart(timestamp: number): number {
  const date = new Date(timestamp);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

/** 取下一个自然月的起点，用于告诉用户配额何时重置。 */
export function nextMonthStart(timestamp: number): number {
  const date = new Date(timestamp);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
}

/** 本月已使用的修改次数。上下界都要卡：未来时间戳（如设备改过时间）不得计入本月。 */
export function monthlyEditCount(profile: StoredProfile, now: number): number {
  const from = monthStart(now);
  const to = nextMonthStart(now);
  return (profile.editTimestamps ?? [])
    .filter((value) => typeof value === 'number' && Number.isFinite(value) && value >= from && value < to)
    .length;
}

/** 仅保留最近的历史时间戳，避免文档无限增长。 */
export function trimEditTimestamps(values: readonly number[]): number[] {
  return [...values].sort((left, right) => left - right).slice(-EDIT_TIMESTAMPS_RETENTION);
}

/** 显示 ID 校验：CS + 至少两位数字。 */
export const DISPLAY_ID_PATTERN = /^CS\d{2,}$/;

export function isValidDisplayId(value: unknown): value is string {
  return typeof value === 'string' && DISPLAY_ID_PATTERN.test(value);
}

/** 序号 → 显示 ID：两位打底（CS01），超过 99 自然进位（CS100）。 */
export function formatDisplayId(seq: number): string {
  return `CS${String(seq).padStart(2, '0')}`;
}

export interface ProfileDataSource {
  getByOwnerId(ownerId: string): Promise<StoredProfile | null>;
  getLegacyByOpenId(openId: string): Promise<StoredProfile | null>;
  initialize(ownerId: string, profile: StoredProfile): Promise<StoredProfile>;
  update(ownerId: string, profile: StoredProfile): Promise<void>;
  /**
   * 在事务内分配下一个显示 ID，并把资料与序号一起原子写入。
   * 已存在资料（哈希 ownerId 或 legacy openId）时返回既有资料、不重新分配。
   */
  initializeWithDisplayId(
    ownerId: string,
    openId: string,
    profile: StoredProfile
  ): Promise<StoredProfile>;
  /**
   * 给已存在但没有显示 ID 的老用户补号（幂等：已有 displayId 时原样返回）。
   * 用于补号上线后老用户首次访问时补齐。
   */
  backfillDisplayId(ownerId: string, openId: string): Promise<StoredProfile | null>;
  /** 读取当前用户收藏的门店 ID（哈希 ownerId 与 legacy openId 合并去重），供聚合接口一次返回。 */
  listFavoriteStoreIds(ownerId: string, openId: string): Promise<string[]>;
  /**
   * 在事务内按配额更新资料：读当前资料 → 校验本月修改次数 → 追加时间戳并写入。
   *
   * 配额判断必须与写入同处一个事务，否则并发提交可以绕过「每月 N 次」的限制。
   * 返回 `quota_exceeded` 表示已达上限（未写入），返回 `null` 表示用户不存在。
   */
  updateWithQuota(
    ownerId: string,
    openId: string,
    changes: { nickname?: string; avatarPath?: string },
    limit: number,
    now: number
  ): Promise<{ status: 'updated'; profile: StoredProfile } | { status: 'quota_exceeded'; resetAt: number } | null>;
}

function rejectClientOwnership(input: Record<string, unknown>): void {
  if (Object.prototype.hasOwnProperty.call(input, 'ownerId') || Object.prototype.hasOwnProperty.call(input, 'openId')) {
    throw new CloudFunctionError('INVALID_ARGUMENT', '所有者字段不允许由客户端提供');
  }
}

async function useDataSource<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch {
    throw new CloudFunctionError('UNAVAILABLE', '资料服务暂时不可用');
  }
}

/**
 * 投影给客户端的资料。
 *
 * 同时返回**本月已用修改次数**与上限，供页面显示"本月还可修改 N 次"；
 * 这是服务端的权威值，客户端不自行计数（否则可被绕过、也会与真实状态不一致）。
 */
const clientProfile = (value: StoredProfile, now: number) => ({
  id: value.displayId ?? 'cloud-user',
  nickname: value.nickname,
  avatarPath: value.avatarPath,
  authenticated: true,
  displayId: value.displayId ?? '',
  editCountThisMonth: monthlyEditCount(value, now),
  monthlyEditLimit: MONTHLY_EDIT_LIMIT
});

export function handleProfile(
  event: unknown,
  context: CloudFunctionContext,
  source: ProfileDataSource,
  now = Date.now
): Promise<CloudEnvelope<unknown>> {
  return handleEnvelope(context.requestId, async () => {
    const input = asRecord(event);
    rejectClientOwnership(input);
    const openId = requireOpenId(context.openId);
    const ownerId = hashOpenId(openId);
    const action = requiredAction(input.action);
    if (action !== 'get' && action !== 'initialize' && action !== 'update' && action !== 'getWithFavorites') {
      throw new CloudFunctionError('INVALID_ARGUMENT', '不支持的操作');
    }

    const hashedProfile = await useDataSource(() => source.getByOwnerId(ownerId));
    let existing = hashedProfile ?? await useDataSource(() => source.getLegacyByOpenId(openId));
    // 补号：老用户已有资料但没有 displayId 时，在事务内补一个（幂等，失败不阻塞读取）
    if (existing && !isValidDisplayId(existing.displayId)) {
      try {
        existing = await source.backfillDisplayId(ownerId, openId) ?? existing;
      } catch {
        // 补号失败不影响本次读取，下次访问会再试
      }
    }
    // 读取类动作用当前时间计算「本月已用次数」
    const readTimestamp = now();
    if (action === 'get') {
      return existing ? clientProfile(existing, readTimestamp) : null;
    }
    if (action === 'getWithFavorites') {
      const favoriteStoreIds = await useDataSource(() => source.listFavoriteStoreIds(ownerId, openId));
      return {
        profile: existing ? clientProfile(existing, readTimestamp) : null,
        favoriteStoreIds
      };
    }
    if (action === 'update') {
      const nickname = typeof input.nickname === 'string' && input.nickname.length > 0 ? input.nickname : undefined;
      const avatarPath = typeof input.avatarPath === 'string' && input.avatarPath.length > 0 ? input.avatarPath : undefined;
      if (nickname === undefined && avatarPath === undefined) {
        throw new CloudFunctionError('INVALID_ARGUMENT', '至少需要提供昵称或头像路径');
      }
      if (!hashedProfile) {
        throw new CloudFunctionError('NOT_FOUND', '用户资料不存在，请先初始化');
      }
      const timestamp = now();
      // 配额与写入在同一事务内判定，避免并发提交绕过「每月 N 次」
      const outcome = await useDataSource(() => source.updateWithQuota(
        ownerId,
        openId,
        { ...(nickname !== undefined ? { nickname } : {}), ...(avatarPath !== undefined ? { avatarPath } : {}) },
        MONTHLY_EDIT_LIMIT,
        timestamp
      ));
      if (outcome === null) {
        throw new CloudFunctionError('NOT_FOUND', '用户资料不存在，请先初始化');
      }
      if (outcome.status === 'quota_exceeded') {
        const resetDate = new Date(outcome.resetAt);
        throw new CloudFunctionError(
          'QUOTA_EXCEEDED',
          `资料每月最多修改 ${MONTHLY_EDIT_LIMIT} 次，本月的次数已用完，${resetDate.getUTCMonth() + 1} 月 1 日可再次修改`
        );
      }
      return clientProfile(outcome.profile, timestamp);
    }
    if (existing) {
      return clientProfile(existing, readTimestamp);
    }

    const timestamp = now();
    const profile: StoredProfile = {
      nickname: '微信用户',
      avatarPath: '',
      createdAt: timestamp,
      updatedAt: timestamp
    };
    // 新用户首次初始化：在同一事务内分配 CS 序号并写入资料，避免并发重号
    return clientProfile(
      await useDataSource(() => source.initializeWithDisplayId(ownerId, openId, profile)),
      timestamp
    );
  });
}

import { beforeEach, describe, expect, it } from 'vitest';
import {
  handleProfile,
  MONTHLY_EDIT_LIMIT,
  monthStart,
  monthlyEditCount,
  nextMonthStart,
  trimEditTimestamps,
  type ProfileDataSource,
  type StoredProfile
} from './handler';

/**
 * 需求：「允许用户修改头像和用户名（每月三次）」。
 * 配额必须**服务端**强制，否则客户端可以绕过。
 */

/** 2026-10-15 12:00 UTC。 */
const OCTOBER = Date.UTC(2026, 9, 15, 12, 0, 0);
const NOVEMBER = Date.UTC(2026, 10, 2, 3, 0, 0);

function profileWith(timestamps: number[]): StoredProfile {
  return {
    nickname: '微信用户',
    avatarPath: '',
    createdAt: OCTOBER,
    updatedAt: OCTOBER,
    displayId: 'CS01',
    editTimestamps: timestamps
  };
}

interface SourceState {
  stored: StoredProfile | null;
  writes: StoredProfile[];
}

/** 按真实语义实现配额：与写入同处一个"事务"，达上限则拒绝且不写。 */
function quotaSource(state: SourceState): ProfileDataSource {
  return {
    async getByOwnerId() { return state.stored; },
    async getLegacyByOpenId() { return null; },
    async initialize() { throw new Error('not used'); },
    async update() { throw new Error('update 已被 updateWithQuota 取代'); },
    async initializeWithDisplayId() { throw new Error('not used'); },
    async backfillDisplayId() { return state.stored; },
    async listFavoriteStoreIds() { return []; },
    async updateWithQuota(ownerId, _openId, changes, limit, now) {
      void ownerId;
      if (!state.stored) return null;
      if (monthlyEditCount(state.stored, now) >= limit) {
        return { status: 'quota_exceeded' as const, resetAt: nextMonthStart(now) };
      }
      const updated: StoredProfile = {
        ...state.stored,
        ...changes,
        updatedAt: now,
        editTimestamps: trimEditTimestamps([...(state.stored.editTimestamps ?? []), now])
      };
      state.stored = updated;
      state.writes.push(updated);
      return { status: 'updated' as const, profile: updated };
    }
  };
}

beforeEach(() => {
  // 每个用例独立，避免相互影响
});

describe('monthly edit quota helpers', () => {
  it('counts only timestamps inside the current calendar month', () => {
    const profile = profileWith([
      Date.UTC(2026, 9, 1, 0, 0, 0),
      Date.UTC(2026, 9, 15, 8, 0, 0),
      // 9 月 30 日与 11 月 1 日都不属于 10 月
      Date.UTC(2026, 8, 30, 23, 59, 59),
      Date.UTC(2026, 10, 1, 0, 0, 0)
    ]);
    expect(monthlyEditCount(profile, OCTOBER)).toBe(2);
  });

  it('does not count future timestamps towards the current month', () => {
    // 设备时间被改到未来时，写入的时间戳可能落在下个月；它不该占用本月的额度
    const profile = profileWith([Date.UTC(2026, 10, 5), Date.UTC(2026, 11, 5)]);
    expect(monthlyEditCount(profile, OCTOBER)).toBe(0);
    // 到了那个月才计入
    expect(monthlyEditCount(profile, Date.UTC(2026, 10, 20))).toBe(1);
  });

  it('treats a missing timestamp list as zero used', () => {
    const profile: StoredProfile = { nickname: 'n', avatarPath: '', createdAt: 0, updatedAt: 0 };
    expect(monthlyEditCount(profile, OCTOBER)).toBe(0);
  });

  it('uses calendar month boundaries, so the quota resets on the 1st', () => {
    expect(monthStart(OCTOBER)).toBe(Date.UTC(2026, 9, 1));
    expect(nextMonthStart(OCTOBER)).toBe(Date.UTC(2026, 10, 1));
    expect(nextMonthStart(NOVEMBER)).toBe(Date.UTC(2026, 11, 1));

    // 10 月的用满，到了 11 月就是全新的额度
    const used = profileWith([Date.UTC(2026, 9, 2), Date.UTC(2026, 9, 9), Date.UTC(2026, 9, 20)]);
    expect(monthlyEditCount(used, OCTOBER)).toBe(3);
    expect(monthlyEditCount(used, NOVEMBER)).toBe(0);
  });

  it('keeps the stored timestamp list bounded', () => {
    const many = Array.from({ length: 200 }, (_, index) => index + 1);
    const trimmed = trimEditTimestamps(many);
    expect(trimmed.length).toBeLessThanOrEqual(60);
    // 保留的是最近的
    expect(trimmed[trimmed.length - 1]).toBe(200);
  });
});

describe('server-enforced edit quota', () => {
  it(`allows exactly ${MONTHLY_EDIT_LIMIT} edits per month and rejects the next one`, async () => {
    const state: SourceState = { stored: profileWith([]), writes: [] };
    const source = quotaSource(state);

    for (let attempt = 1; attempt <= MONTHLY_EDIT_LIMIT; attempt += 1) {
      const result = await handleProfile(
        { action: 'update', nickname: `昵称${attempt}` },
        { openId: 'raw-openid', requestId: `r${attempt}` },
        source,
        () => OCTOBER + attempt
      );
      expect(result.ok).toBe(true);
      expect(result.data).toMatchObject({ editCountThisMonth: attempt, monthlyEditLimit: MONTHLY_EDIT_LIMIT });
    }

    const rejected = await handleProfile(
      { action: 'update', nickname: '第四次' },
      { openId: 'raw-openid', requestId: 'r4' },
      source,
      () => OCTOBER + 100
    );
    expect(rejected.ok).toBe(false);
    expect(rejected.error?.code).toBe('QUOTA_EXCEEDED');
    // 被拒绝时不得写入
    expect(state.writes).toHaveLength(MONTHLY_EDIT_LIMIT);
    expect(state.stored?.nickname).toBe(`昵称${MONTHLY_EDIT_LIMIT}`);
  });

  it('grants a fresh quota in the next month', async () => {
    const state: SourceState = {
      stored: profileWith([Date.UTC(2026, 9, 2), Date.UTC(2026, 9, 9), Date.UTC(2026, 9, 20)]),
      writes: []
    };
    const result = await handleProfile(
      { action: 'update', nickname: '十一月改名' },
      { openId: 'raw-openid', requestId: 'r' },
      quotaSource(state),
      () => NOVEMBER
    );
    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({ nickname: '十一月改名', editCountThisMonth: 1 });
  });

  it('counts avatar and nickname changes against the same quota', async () => {
    const state: SourceState = { stored: profileWith([]), writes: [] };
    const source = quotaSource(state);
    await handleProfile(
      { action: 'update', avatarPath: 'cloud://a.jpg' },
      { openId: 'raw-openid', requestId: 'r1' }, source, () => OCTOBER + 1
    );
    const second = await handleProfile(
      { action: 'update', nickname: '改个名' },
      { openId: 'raw-openid', requestId: 'r2' }, source, () => OCTOBER + 2
    );
    expect(second.data).toMatchObject({ editCountThisMonth: 2 });
  });

  it('ignores any client-supplied timestamp list', async () => {
    const state: SourceState = {
      stored: profileWith([Date.UTC(2026, 9, 2), Date.UTC(2026, 9, 9), Date.UTC(2026, 9, 20)]),
      writes: []
    };
    // 客户端伪造 editTimestamps 想重置配额（不带 ownerId，以免先撞上"禁止客户端提供所有者字段"）
    const result = await handleProfile(
      { action: 'update', nickname: '想绕过', editTimestamps: [], editCountThisMonth: 0 },
      { openId: 'raw-openid', requestId: 'r' },
      quotaSource(state),
      () => OCTOBER
    );
    expect(result.error?.code).toBe('QUOTA_EXCEEDED');
    expect(state.writes).toHaveLength(0);
  });

  it('rejects a client-supplied ownerId before touching the profile', async () => {
    const state: SourceState = { stored: profileWith([]), writes: [] };
    const result = await handleProfile(
      { action: 'update', nickname: 'x', ownerId: 'forged' },
      { openId: 'raw-openid', requestId: 'r' },
      quotaSource(state),
      () => OCTOBER
    );
    expect(result.error?.code).toBe('INVALID_ARGUMENT');
    expect(state.writes).toHaveLength(0);
  });
});

describe('quota surfaced on reads', () => {
  it('reports the used count so the page can show remaining edits', async () => {
    const state: SourceState = { stored: profileWith([Date.UTC(2026, 9, 3)]), writes: [] };
    const result = await handleProfile(
      { action: 'getWithFavorites' },
      { openId: 'raw-openid', requestId: 'r' },
      quotaSource(state),
      () => OCTOBER
    );
    expect(result.data).toMatchObject({
      profile: { editCountThisMonth: 1, monthlyEditLimit: MONTHLY_EDIT_LIMIT }
    });
  });
});

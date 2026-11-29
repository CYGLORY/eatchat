import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { deriveProfileState } from '../../miniprogram/pages/profile/profile-state';
import type { VisitorProfile } from '../../miniprogram/models/profile';

/**
 * 「我的」页 CS 编号的显示链路回归。
 *
 * 背景（2026-10-10 用户反馈「用户 id 不显示了」）：生产数据、云端函数与渲染代码
 * 都正确，根因是**本地资料缓存里存着补号之前的老资料**（没有 `displayId`），
 * 而 `loadProfile()` 在缓存未过期时不会刷新、`renderCachedOrLocal()` 直接用该缓存
 * 渲染，于是编号一直不出现。修复方式是给资料缓存键升版，让旧缓存自然失效。
 */
function serverProfile(displayId: string): VisitorProfile {
  // 服务端 clientProfile 的等价形状
  return { id: displayId, nickname: '微信用户', avatarPath: '', authenticated: true, displayId };
}

describe('display id rendering chain', () => {
  it('survives the local cache round-trip and yields a visible label', () => {
    const profile = serverProfile('CS01');
    // 缓存写入/读取走 JSON 序列化，字段不得丢失
    const cached = JSON.parse(JSON.stringify({ profile, favoriteIds: ['store-1'] })) as { profile: VisitorProfile };

    expect(cached.profile.displayId).toBe('CS01');
    const state = deriveProfileState(cached.profile, ['store-1'], true, cached.profile.authenticated);
    expect(state.displayIdLabel).toBe('ID: CS01');
  });

  it('hides the label for a pre-backfill cached profile, which is why the cache key was bumped', () => {
    // 补号之前写入缓存的老资料：authenticated 为 true，但没有 displayId
    const stale: VisitorProfile = { id: 'cloud-user', nickname: '微信用户', avatarPath: '', authenticated: true };

    const state = deriveProfileState(stale, [], true, stale.authenticated);
    expect(state.displayIdLabel).toBe('');
  });

  it('bumps the profile cache key so stale caches cannot shadow the id forever', async () => {
    const cache = await readFile('miniprogram/services/swr-cache.ts', 'utf8');
    expect(cache).toContain("export const PROFILE_CACHE_KEY = 'profile:v2';");
    // 文档化升版原因，避免以后被当成笔误改回去
    expect(cache).toContain('displayId');
  });

  it('reads and writes the profile cache through the shared key only', async () => {
    const page = await readFile('miniprogram/pages/profile/index.ts', 'utf8');
    // 页面不得硬编码旧键，否则升版只生效一半
    expect(page).not.toContain("readSwrCache<ProfileCacheData>('profile')");
    expect(page).not.toMatch(/writeSwrCache\('profile'/);
    expect(page).toContain('readSwrCache<ProfileCacheData>(PROFILE_CACHE_KEY)');
    expect(page).toContain('writeSwrCache(PROFILE_CACHE_KEY');
  });
});

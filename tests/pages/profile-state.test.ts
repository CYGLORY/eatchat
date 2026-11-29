import { describe, expect, it } from 'vitest';
import { deriveProfileState } from '../../miniprogram/pages/profile/profile-state';
import {
  consumeHomeNavigationIntent,
  setHomeNavigationIntent
} from '../../miniprogram/services/app-events';
import { getAuthService, resetAuthServiceForTests } from '../../miniprogram/services/auth-service';
import type { VisitorProfile } from '../../miniprogram/models/profile';

const ANON: VisitorProfile = { id: 'v', nickname: '一只胖胖', avatarPath: '', authenticated: false };
const AUTHENTICATED: VisitorProfile = { id: 'u', nickname: '用户', avatarPath: '', authenticated: true };

describe('profile page state', () => {
  it('calculates the live unique favorite count', () => {
    expect(
      deriveProfileState(ANON, ['store-a', 'store-b', 'store-a'], false, false).favoriteCount
    ).toBe(2);
  });

  it('disables login when not available', () => {
    const state = deriveProfileState(ANON, [], false, false);
    expect(state.loginDisabled).toBe(true);
    expect(state.loginAvailable).toBe(false);
    expect(state.identityLabel).toBe('游客模式');
  });

  it('enables login when available and not yet authenticated', () => {
    const state = deriveProfileState(ANON, [], true, false);
    expect(state.loginDisabled).toBe(false);
    expect(state.loginAvailable).toBe(true);
  });

  it('disables login when already authenticated', () => {
    const state = deriveProfileState(AUTHENTICATED, [], true, true);
    expect(state.loginDisabled).toBe(true);
    expect(state.identityLabel).toBe('已登录');
  });

  it('auth service rejects login in local mode', async () => {
    resetAuthServiceForTests();
    const auth = getAuthService();
    expect(auth.isAvailable()).toBe(false);
    await expect(auth.beginLogin()).rejects.toThrow('登录仅在云端环境可用');
  });

  it('consumes a home navigation intent exactly once', () => {
    setHomeNavigationIntent('favorites');
    expect(consumeHomeNavigationIntent()).toBe('favorites');
    expect(consumeHomeNavigationIntent()).toBeNull();
  });
});

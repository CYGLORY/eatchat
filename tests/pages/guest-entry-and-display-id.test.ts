import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import type { VisitorProfile } from '../../miniprogram/models/profile';
import { shouldRedirectGuestToProfile } from '../../miniprogram/pages/home/home-entry-guard';
import { deriveProfileState } from '../../miniprogram/pages/profile/profile-state';

function profile(overrides: Partial<VisitorProfile> = {}): VisitorProfile {
  return {
    id: 'cloud-user',
    nickname: '微信用户',
    avatarPath: '',
    authenticated: true,
    ...overrides
  };
}

describe('guest cold-start redirect', () => {
  it('redirects when there is no cached profile at all (first use)', () => {
    expect(shouldRedirectGuestToProfile(null)).toBe(true);
    expect(shouldRedirectGuestToProfile(undefined)).toBe(true);
    expect(shouldRedirectGuestToProfile({})).toBe(true);
  });

  it('redirects when the cached profile is not authenticated', () => {
    expect(shouldRedirectGuestToProfile({ profile: profile({ authenticated: false }) })).toBe(true);
  });

  it('redirects when the cache has no profile object', () => {
    expect(shouldRedirectGuestToProfile({ favoriteIds: ['store-1'] })).toBe(true);
  });

  it('does not redirect a logged-in user', () => {
    expect(shouldRedirectGuestToProfile({ profile: profile({ authenticated: true }) })).toBe(false);
  });

  it('wires the guard into home onLoad only, so tab switches are unaffected', async () => {
    const page = await readFile('miniprogram/pages/home/index.ts', 'utf8');

    expect(page).toContain('if (this.maybeRedirectGuestToProfile()) return;');
    expect(page).toContain("url: '/pages/profile/index'");
    expect(page).toContain('shouldRedirectGuestToProfile(cached)');
    // 轻提示（toast），不新增模态框打扰用户
    expect(page).toContain("title: '登录后可同步收藏与关注'");
    // onShow 不得包含该跳转，否则每次切回「主页」都会被弹走
    const onShow = page.slice(page.indexOf('onShow()'), page.indexOf('onUnload()'));
    expect(onShow).not.toContain('maybeRedirectGuestToProfile');
  });
});

describe('profile display id label', () => {
  it('shows the id badge only for an authenticated user with an assigned id', () => {
    expect(deriveProfileState(profile({ displayId: 'CS01' }), ['store-1'], true, true))
      .toMatchObject({ displayIdLabel: 'ID: CS01', favoriteCount: 1 });
  });

  it('omits the badge before the id is assigned', () => {
    expect(deriveProfileState(profile({ displayId: '' }), [], true, true))
      .toMatchObject({ displayIdLabel: '' });
    expect(deriveProfileState(profile(), [], true, true))
      .toMatchObject({ displayIdLabel: '' });
  });

  it('never shows an id for a guest', () => {
    expect(deriveProfileState(profile({ authenticated: false, displayId: 'CS01' }), [], true, false))
      .toMatchObject({ displayIdLabel: '', identityLabel: '游客模式' });
  });

  it('renders the badge in the profile page', async () => {
    const [template, styles] = await Promise.all([
      readFile('miniprogram/pages/profile/index.wxml', 'utf8'),
      readFile('miniprogram/pages/profile/index.wxss', 'utf8')
    ]);

    expect(template).toContain('profile__display-id');
    expect(template).toContain('{{displayIdLabel}}');
    expect(styles).toContain('.profile__display-id {');
  });

  it('recomputes the id label on every path that sets the profile', async () => {
    const page = await readFile('miniprogram/pages/profile/index.ts', 'utf8');

    // 回归：handleLogin 曾只 setData({ profile })，导致登录成功后 displayIdLabel 为空、徽标不出现。
    // 所有写入 profile 的路径都必须经 deriveProfileState。
    const profileAssignments = page.match(/setData\(\{[^}]*profile,/g) ?? [];
    expect(profileAssignments).toHaveLength(0);
    expect(page).toContain('const state = deriveProfileState(profile, favoriteIds, true, profile.authenticated);');
    // handleLogin 覆盖 profile 时必须带上推导出的状态
    const loginBlock = page.slice(page.indexOf('async handleLogin()'), page.indexOf('handleChooseAvatar'));
    expect(loginBlock).toContain('deriveProfileState');
    expect(loginBlock).toContain('...state');
  });
});

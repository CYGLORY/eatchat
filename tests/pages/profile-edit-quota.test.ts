import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import type { VisitorProfile } from '../../miniprogram/models/profile';
import {
  DEFAULT_MONTHLY_EDIT_LIMIT,
  deriveProfileEditState,
  deriveProfileState,
  shouldShowProfileEditor
} from '../../miniprogram/pages/profile/profile-state';

/**
 * 需求：「允许用户修改头像和用户名（每月三次）」。
 * 客户端只负责展示额度与提前拦截，真正的限制在服务端（见 cloudfunctions/profile 的 edit-quota 测试）。
 */

function profile(overrides: Partial<VisitorProfile> = {}): VisitorProfile {
  return {
    id: 'CS01',
    nickname: '老王',
    avatarPath: 'cloud://avatar.jpg',
    authenticated: true,
    displayId: 'CS01',
    ...overrides
  };
}

describe('profile edit quota display', () => {
  it('shows how many edits are left this month', () => {
    expect(deriveProfileEditState(profile({ editCountThisMonth: 0, monthlyEditLimit: 3 })))
      .toEqual({ remainingEdits: 3, canEdit: true, editQuotaLabel: '本月还可修改 3 次' });

    expect(deriveProfileEditState(profile({ editCountThisMonth: 2, monthlyEditLimit: 3 })))
      .toMatchObject({ remainingEdits: 1, canEdit: true });
  });

  it('blocks editing once the monthly quota is used up', () => {
    const state = deriveProfileEditState(profile({ editCountThisMonth: 3, monthlyEditLimit: 3 }));
    expect(state).toMatchObject({ remainingEdits: 0, canEdit: false });
    expect(state.editQuotaLabel).toContain('已用完');
  });

  it('never reports a negative remaining count', () => {
    // 理论上服务端不会写超，但历史数据或并发残留不应让界面出现负数
    expect(deriveProfileEditState(profile({ editCountThisMonth: 9, monthlyEditLimit: 3 })).remainingEdits).toBe(0);
  });

  it('falls back to the default limit when the server omits it', () => {
    const state = deriveProfileEditState(profile());
    expect(state.remainingEdits).toBe(DEFAULT_MONTHLY_EDIT_LIMIT);
    expect(state.canEdit).toBe(true);
  });

  it('exposes the quota through the page state', () => {
    const state = deriveProfileState(profile({ editCountThisMonth: 1, monthlyEditLimit: 3 }), ['a'], true, true);
    expect(state).toMatchObject({ remainingEdits: 2, canEdit: true, displayIdLabel: 'ID: CS01' });
  });
});

describe('profile editor availability', () => {
  /**
   * 2026-10-10 实际踩到：`deriveProfileState` 只把 `authenticated` 当**入参**使用，
   * 没有放进返回值。页面 `data.authenticated` 初值为 false，`setData({ ...state })`
   * 因此永远覆盖不到它 → 依赖它的「修改资料」按钮**一直不显示**。
   */
  it('returns authenticated so the page can gate UI on it', () => {
    expect(deriveProfileState(profile(), [], true, true).authenticated).toBe(true);
    expect(deriveProfileState(profile({ authenticated: false }), [], true, false).authenticated).toBe(false);
  });

  it('exposes every field the template gates on from page data', async () => {
    const [page, template] = await Promise.all([
      readFile('miniprogram/pages/profile/index.ts', 'utf8'),
      readFile('miniprogram/pages/profile/index.wxml', 'utf8')
    ]);

    // 模板里用 wx:if 门控的字段，要么在页面 data 里声明过，要么由推导函数产出；
    // 两者都没有时 setData 覆盖不到它，UI 会静默不出现。
    const gated = [...template.matchAll(/wx:if="\{\{\s*([A-Za-z_][A-Za-z0-9_]*)/g)].map((match) => match[1]);
    expect(gated.length).toBeGreaterThan(0);
    const dataBlock = page.slice(page.indexOf('data: {'), page.indexOf('requestVersion:'));
    const produced = new Set(Object.keys(deriveProfileState(profile(), [], true, true)));
    produced.add('profile');
    gated.forEach((field) => {
      const declared = new RegExp(`\\n\\s*${field}\\s*:`).test(dataBlock);
      expect(`${field}:${declared || produced.has(field)}`).toBe(`${field}:true`);
    });
  });

  it('auto-opens only for a first-time user who never completed the profile', () => {
    expect(shouldShowProfileEditor(profile({ nickname: '微信用户', avatarPath: '' }))).toBe(true);
    // 已完善过的用户不再自动展开，但可以由「修改资料」按钮主动展开
    expect(shouldShowProfileEditor(profile({ nickname: '老王', avatarPath: 'cloud://a.jpg' }))).toBe(false);
    expect(shouldShowProfileEditor(profile({ nickname: '老王', avatarPath: '' }))).toBe(false);
    // 未登录不展开
    expect(shouldShowProfileEditor(profile({ authenticated: false, nickname: '微信用户', avatarPath: '' }))).toBe(false);
  });

  it('offers an explicit edit entry that opens a bottom sheet', async () => {
    const [page, template, sheet, sheetTemplate] = await Promise.all([
      readFile('miniprogram/pages/profile/index.ts', 'utf8'),
      readFile('miniprogram/pages/profile/index.wxml', 'utf8'),
      readFile('miniprogram/components/profile-editor/index.ts', 'utf8'),
      readFile('miniprogram/components/profile-editor/index.wxml', 'utf8')
    ]);

    expect(page).toContain('handleStartEdit()');
    expect(page).toContain('handleCancelEdit()');
    expect(template).toContain('bindtap="handleStartEdit"');
    expect(template).toContain('修改资料');
    // 页面不再内联编辑表单，改为组件弹窗
    expect(template).toContain('<profile-editor');
    expect(template).toContain('visible="{{showProfileEditor}}"');
    expect(template).toContain('bind:save="handleSaveProfile"');
    // 底部弹出面板：遮罩点击关闭 + 面板 catchtap 防穿透（与 feedback-sheet 一致）
    expect(sheetTemplate).toContain('profile-editor__mask');
    expect(sheetTemplate).toContain('bindtap="handleClose"');
    expect(sheetTemplate).toContain('catchtap="handleSheetTap"');
    expect(sheet).toContain("triggerEvent('cancel')");
    expect(sheet).toContain("triggerEvent('save')");
    // 额度只在弹窗内展示，主页面不显示剩余次数
    expect(template).toContain('remaining-edits="{{remainingEdits}}"');
    expect(sheetTemplate).toContain('本月还可修改 {{remainingEdits}} 次');
    expect(template).not.toContain('profile__quota');
    expect(template).not.toContain('{{editQuotaLabel}}');
    // 额度用尽时禁用保存并展示原因
    expect(sheetTemplate).toContain('disabled="{{!canEdit}}"');
    expect(sheetTemplate).toContain('本月修改次数已用完');
  });

  it('surfaces the server quota error instead of a generic failure', async () => {
    const page = await readFile('miniprogram/pages/profile/index.ts', 'utf8');
    expect(page).toContain("error.code === 'QUOTA_EXCEEDED'");
    expect(page).toContain('本月修改次数已用完');
  });

  /**
   * 与登录路径同类的隐患：保存资料后只 setData({ profile }) 会让 displayIdLabel
   * 与额度等派生字段保持旧值。所有写入 profile 的路径都必须经 deriveProfileState。
   */
  it('routes the save path through deriveProfileState', async () => {
    const page = await readFile('miniprogram/pages/profile/index.ts', 'utf8');
    const saveBlock = page.slice(page.indexOf('async handleSaveProfile()'), page.indexOf('handleStartEdit()'));

    expect(saveBlock).toContain('deriveProfileState(updated');
    expect(saveBlock).toContain('...deriveProfileState');
    expect(saveBlock).not.toMatch(/setData\(\{\s*profile:/);
    // 全局也不应再出现绕过推导的裸赋值
    expect(page).not.toMatch(/setData\(\{\s*profile,\s*\n/);
  });
});

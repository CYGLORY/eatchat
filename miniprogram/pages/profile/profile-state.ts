import type { VisitorProfile } from '../../models/profile';

export interface ProfileViewState {
  profile: VisitorProfile;
  favoriteCount: number;
  identityLabel: string;
  loginDisabled: boolean;
  loginAvailable: boolean;
  /**
   * 当前是否已登录。
   *
   * 必须由这里返回而不是让页面自己维护：页面 `data.authenticated` 初值为 false，
   * 若推导函数不返回它，`setData({ ...state })` 就永远不会覆盖它，
   * 依赖它的 UI（如「修改资料」按钮）会一直不显示。
   */
  authenticated: boolean;
  /** 展示给用户的编号，如 `ID: CS01`；未分配时为空字符串。 */
  displayIdLabel: string;
  /** 本月剩余可修改次数。 */
  remainingEdits: number;
  /** 是否还有额度可以修改资料。 */
  canEdit: boolean;
  /** 额度说明，如「本月还可修改 3 次」。 */
  editQuotaLabel: string;
}

/**
 * 首次登录后昵称仍为默认值且未设置头像时，展示资料完善表单。
 * 集中此判断，避免各调用点（首屏渲染/缓存命中/网络刷新/登录）出现不一致。
 */
export function shouldShowProfileEditor(profile: VisitorProfile): boolean {
  return profile.authenticated && profile.nickname === '微信用户' && !profile.avatarPath;
}

/** 每月资料修改次数的兜底上限（服务端未返回时使用，与服务端 MONTHLY_EDIT_LIMIT 一致）。 */
export const DEFAULT_MONTHLY_EDIT_LIMIT = 3;

export interface ProfileEditState {
  /** 本月剩余可修改次数。 */
  remainingEdits: number;
  /** 是否还有额度可以修改资料。 */
  canEdit: boolean;
  /** 展示给用户的额度说明，如「本月还可修改 3 次」。 */
  editQuotaLabel: string;
}

/**
 * 由服务端返回的权威计数推导"还能改几次"。
 *
 * 额度用尽时 `canEdit` 为 false，页面据此提前禁用保存并说明原因，
 * 避免用户填完一遍才被服务端拒绝。真正的拦截始终在服务端。
 */
export function deriveProfileEditState(profile: VisitorProfile): ProfileEditState {
  const limit = typeof profile.monthlyEditLimit === 'number' && profile.monthlyEditLimit > 0
    ? profile.monthlyEditLimit
    : DEFAULT_MONTHLY_EDIT_LIMIT;
  const used = typeof profile.editCountThisMonth === 'number' && profile.editCountThisMonth > 0
    ? profile.editCountThisMonth
    : 0;
  const remainingEdits = Math.max(0, limit - used);
  return {
    remainingEdits,
    canEdit: remainingEdits > 0,
    editQuotaLabel: remainingEdits > 0 ? `本月还可修改 ${remainingEdits} 次` : `本月修改次数已用完（每月 ${limit} 次）`
  };
}

export function deriveProfileState(
  profile: VisitorProfile,
  favoriteIds: readonly string[],
  loginAvailable: boolean,
  authenticated: boolean
): ProfileViewState {
  const displayId = authenticated ? (profile.displayId ?? '') : '';
  return {
    profile,
    favoriteCount: new Set(favoriteIds).size,
    identityLabel: authenticated ? '已登录' : '游客模式',
    loginDisabled: authenticated || !loginAvailable,
    loginAvailable,
    authenticated,
    displayIdLabel: displayId ? `ID: ${displayId}` : '',
    ...deriveProfileEditState(profile)
  };
}

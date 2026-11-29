import type { VisitorProfile } from '../../models/profile';

/** 本地资料缓存的形状（与 `profile/index.ts` 写入 `PROFILE_CACHE_KEY` 的结构一致）。 */
export interface CachedProfileRecord {
  profile?: VisitorProfile;
  favoriteIds?: string[];
}

/**
 * 冷启动是否把未登录用户从「主页」引导到「我的」。
 *
 * 只有本地缓存明确显示"已登录"时才放行；其余情况（首次使用无缓存、拒绝过登录、
 * 缓存缺失资料）一律视为未注册，需要引导登录。
 */
export function shouldRedirectGuestToProfile(cached: CachedProfileRecord | null | undefined): boolean {
  return cached?.profile?.authenticated !== true;
}

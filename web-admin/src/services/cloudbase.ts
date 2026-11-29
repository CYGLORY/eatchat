import cloudbase from '@cloudbase/js-sdk';
import { setSessionUser, getSessionUser } from './session';

/**
 * CloudBase 初始化（@cloudbase/js-sdk v3）
 * env 固定为生产环境 ID；accessKey 为 publishable key，
 * 构建时通过 VITE_CLOUDBASE_PUBLISHABLE_KEY 环境变量注入（见 vite.config.ts）
 */
export const CLOUDBASE_ENV_ID = 'cloudbase-d8g56garxf565ee8a';

const PUBLISHABLE_KEY = import.meta.env.VITE_CLOUDBASE_PUBLISHABLE_KEY ?? '';

export const app = cloudbase.init({
  env: CLOUDBASE_ENV_ID,
  region: 'ap-shanghai',
  accessKey: PUBLISHABLE_KEY,
  auth: { detectSessionInUrl: true }
});

export const auth = app.auth({ persistence: 'local' });

export { getSessionUser };

/** 账号密码登录；成功返回用户，失败抛出带友好信息的 Error */
export async function signInWithPassword(username: string, password: string) {
  const { data, error } = await auth.signInWithPassword({ username, password });
  if (error || !data?.session) {
    throw new Error('用户名或密码错误');
  }
  const user = data.session.user;
  const nickname =
    user.user_metadata?.nickname ?? user.user_metadata?.username ?? user.user_metadata?.email ?? username;
  setSessionUser({ uid: user.id ?? '', username, nickname });
  return getSessionUser();
}

/** 会话检查：存在真实会话且非匿名视为已登录 */
export async function hasValidSession(): Promise<boolean> {
  try {
    const { data } = await auth.getSession();
    const session = data?.session;
    if (!session) return false;
    if (session.user?.is_anonymous) return false;
    const username =
      session.user.user_metadata?.username ?? session.user.user_metadata?.email ?? '管理员';
    const nickname =
      session.user.user_metadata?.nickname ?? username;
    setSessionUser({ uid: session.user.id ?? '', username, nickname });
    return true;
  } catch {
    return false;
  }
}

/** 修改密码（通过旧密码校验）；成功返回 true，失败抛出带友好信息的 Error */
export async function changePassword(oldPassword: string, newPassword: string): Promise<void> {
  const { data, error } = await auth.resetPasswordForOld({
    old_password: oldPassword,
    new_password: newPassword
  });
  if (error || !data?.session) {
    switch (error?.code) {
      case 'invalid_password':
        throw new Error('旧密码不正确');
      case 'password_too_weak':
        throw new Error('新密码强度不足，请使用至少 8 位且包含字母和数字的密码');
      case 'user_not_found':
      case 'token_expired':
        throw new Error('登录已失效，请重新登录');
      default:
        throw new Error(error?.message || '密码修改失败，请稍后重试');
    }
  }
}

/** 退出登录 */
export async function signOut(): Promise<void> {
  try {
    await auth.signOut();
  } finally {
    setSessionUser(null);
  }
}

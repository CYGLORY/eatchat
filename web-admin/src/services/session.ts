import type { AdminCapabilities } from '../models/api';

/** 会话级内存缓存（登录/登出/加载能力时更新） */

export interface SessionUser {
  uid: string;
  username?: string;
  nickname?: string;
}

let currentUser: SessionUser | null = null;
let capabilities: AdminCapabilities | null = null;

export function setSessionUser(user: SessionUser | null): void {
  currentUser = user;
}

export function getSessionUser(): SessionUser | null {
  return currentUser;
}

export function getDisplayName(): string {
  return currentUser?.nickname || currentUser?.username || '管理员';
}

export function setCapabilities(value: AdminCapabilities | null): void {
  capabilities = value;
}

export function getCapabilitiesCache(): AdminCapabilities | null {
  return capabilities;
}

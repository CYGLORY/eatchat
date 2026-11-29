import { beforeEach, describe, expect, it } from 'vitest';
import {
  getAuthService,
  resetAuthServiceForTests,
  setAuthProfileRepository
} from '../../miniprogram/services/auth-service';
import type { ProfileRepository } from '../../miniprogram/services/repositories/contracts';

/**
 * 回归测试：模块级导出的 `authService` 常量在模块加载时求值，
 * 云模式的 repository 注入发生在其后，因此任何页面都必须运行时调用
 * getAuthService()，否则会永久拿到 DisabledAuthService（表现为关注按钮点击无响应）。
 */
describe('auth service resolution', () => {
  beforeEach(() => {
    resetAuthServiceForTests();
  });

  it('reports unavailable and refuses login before a repository is injected', async () => {
    const service = getAuthService();
    expect(service.isAvailable()).toBe(false);
    await expect(service.beginLogin()).rejects.toThrow();
  });

  it('becomes available once the cloud profile repository is injected', () => {
    setAuthProfileRepository({ getVisitorProfile: async () => ({}) } as unknown as ProfileRepository);
    expect(getAuthService().isAvailable()).toBe(true);
  });

  it('re-resolves after injection, so a stale module-level constant would differ', () => {
    // 模拟页面模块在注入前捕获的常量
    const capturedEarly = getAuthService();
    expect(capturedEarly.isAvailable()).toBe(false);

    setAuthProfileRepository({ getVisitorProfile: async () => ({}) } as unknown as ProfileRepository);

    // 早期捕获的实例已失效，运行时取值才正确
    expect(capturedEarly.isAvailable()).toBe(false);
    expect(getAuthService().isAvailable()).toBe(true);
  });
});

import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

async function readPage(path: string) {
  const [page, template] = await Promise.all([
    readFile(`miniprogram/pages/${path}/index.ts`, 'utf8'),
    readFile(`miniprogram/pages/${path}/index.wxml`, 'utf8')
  ]);
  return { page, template };
}

describe('follow feature wiring', () => {
  it('renders a two-state follow button bound to the tap handler', async () => {
    const { page, template } = await readPage('blogger-detail');

    expect(template).toContain("{{following ? '已关注' : '关注'}}");
    expect(template).toContain('handleFollowTap');
    expect(template).toContain('blogger-detail__follow--following');
    expect(page).toContain('async handleFollowTap()');
    expect(page).toContain('listFollowingBloggerIds()');
    expect(page).toContain('setFollowing(this.bloggerId, following)');
  });

  it('requires login before following and keeps a usable denial path', async () => {
    const { page } = await readPage('blogger-detail');

    // 未登录先提示登录，用户拒绝时不写入、不重复弹窗
    expect(page).toContain('ensureLoggedIn()');
    expect(page).toContain("title: '需要登录'");
    expect(page).toContain('cancelText: \'暂不\'');
    expect(page).toContain('if (!confirmed) return false;');
    expect(page).toContain('getAuthService().beginLogin()');
    // 未登录（云端不可用）时按钮保持未关注态而非报错
    expect(page).toContain('this.setData({ following: false })');
  });

  it('resolves the auth service at runtime instead of capturing the module constant', async () => {
    const { page } = await readPage('blogger-detail');

    // 回归：`authService` 常量在模块加载时求值，早于云模式 repository 注入，
    // 直接使用会让 loginAvailable 恒为 false，关注按钮点击后无任何响应。
    expect(page).not.toContain("import { authService }");
    expect(page).toContain("import { getAuthService }");
    expect(page).toContain('getAuthService().isAvailable()');
    expect(page).toContain('loginAvailable: getAuthService().isAvailable()');
  });

  it('only prompts for login when the server says the user is not authenticated', async () => {
    const { page } = await readPage('blogger-detail');

    // 回归：此前只判断 loginAvailable（云模式是否支持登录），
    // 导致已登录用户每次点关注都弹登录框。
    expect(page).toContain('authenticated: false');
    expect(page).toContain('async loadLoginState()');
    expect(page).toContain('getProfileFeed()');
    expect(page).toContain('this.setData({ authenticated: profile.authenticated })');
    expect(page).toContain('if (!this.data.authenticated) {');
    expect(page).not.toContain('if (!this.data.loginAvailable || !await this.ensureLoggedIn()) return;');
    // 登录成功后记住状态，取消关注再点也不会重复弹窗
    expect(page).toContain('this.setData({ authenticated: true });');
  });

  it('rolls back the optimistic state when the write fails', async () => {
    const { page } = await readPage('blogger-detail');

    expect(page).toContain('this.setData({ followBusy: true, following })');
    expect(page).toContain('this.setData({ following: !following })');
    expect(page).toContain("title: following ? '关注失败，请重试' : '取消关注失败，请重试'");
    expect(page).toContain('this.setData({ followBusy: false })');
  });

  it('unsubscribes the follow listener on unload', async () => {
    const { page } = await readPage('blogger-detail');

    expect(page).toContain('followEvents.on((event)');
    expect(page).toContain('this.unsubscribeFollows?.()');
  });

  it('offers the 我的关注 filter on the bloggers tab', async () => {
    const { page, template } = await readPage('bloggers');

    // 2026-10-12 产品调整：「我关注的」更名为「我的关注」，位置移到原「地区推荐」处
    expect(template).toContain('我的关注');
    expect(template).not.toContain('我关注的<');
    expect(template).toContain('handleFollowFilterChange');
    expect(template).toContain("followFilter === 'following'");
    expect(page).toContain("consumeBloggersFollowFilterIntent()");
    expect(page).toContain('applyFollowFilter()');
    // 关注筛选是本地过滤，不重新请求目录
    expect(page).toContain('this.allItems.filter((item) => following.has(item.id))');
    expect(page).toContain('还没有关注的博主');
  });

  it('exposes the following count and entry on the profile page', async () => {
    const { page, template } = await readPage('profile');

    expect(template).toContain('我关注的博主');
    expect(template).toContain('{{followingCount}}');
    expect(template).toContain('handleOpenFollowing');
    expect(page).toContain('setBloggersFollowFilterIntent()');
    expect(page).toContain("url: '/pages/bloggers/index'");
    expect(page).toContain('consumeBloggersFollowFilterIntent()');
    expect(page).toContain('refreshFollowingCount()');
  });
});

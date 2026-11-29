import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

/**
 * 2026-10-12 产品决定：
 * 1) 移除「博主」页的按城市筛选（城市数据来自稀疏字段，筛选结果不可靠）；
 * 2) 回退 1.0.50 的相关改动（门店只取 20 条、城市上限 5 恢复原状）；
 * 3) 「我关注的」更名为「我的关注」，位置移到原「地区推荐」处。
 *
 * 这组断言锁住当前形态，防止筛选 UI 或已删逻辑悄悄回潮。
 */
async function readPage(name: string) {
  const [page, template, styles, config] = await Promise.all([
    readFile(`miniprogram/pages/${name}/index.ts`, 'utf8'),
    readFile(`miniprogram/pages/${name}/index.wxml`, 'utf8'),
    readFile(`miniprogram/pages/${name}/index.wxss`, 'utf8'),
    readFile(`miniprogram/pages/${name}/index.json`, 'utf8')
  ]);
  return { page, template, styles, config };
}

describe('bloggers page: city filter removed', () => {
  it('has no city picker UI or logic left', async () => {
    const { page, template, styles, config } = await readPage('bloggers');

    expect(template).not.toContain('全部城市');
    expect(template).not.toContain('region-picker');
    expect(template).not.toContain('handleOpenRegionPicker');
    expect(styles).not.toContain('region-picker');

    expect(page).not.toContain('regionPickerOpen');
    expect(page).not.toContain('cityOptions');
    expect(page).not.toContain('refreshCityOptions');
    expect(page).not.toContain('handleRegionToggle');
    expect(page).not.toContain('deriveCoveredCities');

    // filter-bar 只用于排序，排序入口已随「地区推荐」一起移除
    expect(config).not.toContain('filter-bar');
    expect(template).not.toContain('sortOptions');
    expect(template).not.toContain('地区推荐');
  });

  it('keeps only keyword search and the renamed follow filter', async () => {
    const { page, template } = await readPage('bloggers');

    // 搜索仍在
    expect(template).toContain('bindinput="handleSearch"');
    // 关注筛选已更名为「我的关注」，且只剩这一处筛选控件
    expect(template).toContain('我的关注');
    expect(template).not.toContain('我关注的<');
    // 列表仍按更新时间倒序（排序入口移除，语义保留）
    expect(page).toContain('deriveBloggerView(bloggers, { search: this.data.search })');
  });

  it('no longer loads stores, because the list drops the frequent-city chips', async () => {
    const { page } = await readPage('bloggers');
    const state = await readFile('miniprogram/pages/bloggers/blogger-state.ts', 'utf8');

    // 列表页不再展示常去城市，因此也不需要门店数据（省掉一次云调用，
    // 同时彻底摆脱服务端 20 条上限带来的"城市不全"）
    expect(page).not.toContain('listStores(');
    expect(page).not.toContain('deriveBloggerSpots');
    expect(page).not.toContain('spots:');
    // deriveBloggerSpots 仍由"博主详情页"使用，函数本身保留（上限 5 也在）
    expect(state).toContain('export function deriveBloggerSpots');
    expect(state).toContain('MAX_SPOT_COUNT = 5');
  });

  it('removes the city chips from the blogger card component', async () => {
    const [template, styles, component] = await Promise.all([
      readFile('miniprogram/components/blogger-card/index.wxml', 'utf8'),
      readFile('miniprogram/components/blogger-card/index.wxss', 'utf8'),
      readFile('miniprogram/components/blogger-card/index.ts', 'utf8')
    ]);

    expect(template).not.toContain('spots');
    expect(template).not.toContain('blogger-card__spot');
    expect(styles).not.toContain('blogger-card__spot');
    expect(component).not.toContain('spots:');
  });

  /**
   * 删除城市选择器样式时曾把 `.bloggers__list` 一起截掉，
   * 导致博主卡片之间失去间隔、左右失去留白（用户截图反馈）。
   */
  it('keeps the list container spacing that separates blogger cards', async () => {
    const { styles } = await readPage('bloggers');

    expect(styles).toContain('.bloggers__list');
    expect(styles).toMatch(/\.bloggers__list\s*\{[^}]*gap:\s*18rpx/);
    expect(styles).toMatch(/\.bloggers__list\s*\{[^}]*padding:\s*0 20rpx 36rpx/);
  });
});

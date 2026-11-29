import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('blogger detail map centering', () => {
  it('centers the map on the fuzzy location, falling back to the first store', async () => {
    const [page, template] = await Promise.all([
      readFile('miniprogram/pages/blogger-detail/index.ts', 'utf8'),
      readFile('miniprogram/pages/blogger-detail/index.wxml', 'utf8')
    ]);

    // 默认中心：模糊定位优先
    expect(page).toContain('pickMapCenter(stores: readonly Store[], explicitOrigin?: Coordinate | null)');
    expect(page).toContain("const origin = explicitOrigin === undefined ? this.data.origin : explicitOrigin;");
    expect(page).toContain("return { name: '我的位置', latitude: origin.latitude, longitude: origin.longitude };");
    // 未授权/失败才回退到首个门店，再回退默认城市
    expect(page).toContain('if (stores.length === 0)');
    expect(page).toContain('const center = stores[0];');
    expect(template).toContain('{{mapCenter.latitude}}');
    expect(template).toContain('{{mapCenter.longitude}}');
  });

  it('requests the fuzzy location when entering the map tab', async () => {
    const { page } = { page: await readFile('miniprogram/pages/blogger-detail/index.ts', 'utf8') };

    expect(page).toContain("if (tab === 'map') void this.locateForMap();");
    expect(page).toContain('async locateForMap()');
    expect(page).toContain('await locationService.locate()');
    // 只在尚未取到定位时请求，避免每次切标签都重新定位
    expect(page).toContain('if (this.data.locating || this.data.origin) return;');
    // 定位失败不阻塞页面，仅提示并保留门店中心
    expect(page).toContain('this.setData({ locationDenied: true });');
    expect(page).toContain('未获得定位，暂显示已收录门店位置');
  });

  it('keeps the map centered correctly when the origin arrives later', async () => {
    const page = await readFile('miniprogram/pages/blogger-detail/index.ts', 'utf8');

    // 定位是异步返回的：回来后重算中心，且切到地图时也重算
    expect(page).toContain('mapCenter: this.pickMapCenter(this.allStores, origin)');
    expect(page).toContain("mapCenter: activeTab === 'map' ? center : this.data.mapCenter");
    expect(page).toContain('this.allStores = stores;');
  });

  it('wires the locate button on the map and recovers a denied permission', async () => {
    const [page, template] = await Promise.all([
      readFile('miniprogram/pages/blogger-detail/index.ts', 'utf8'),
      readFile('miniprogram/pages/blogger-detail/index.wxml', 'utf8')
    ]);

    // 此前该按钮未绑定事件，点了没有反应
    expect(template).toContain('bind:locate="handleLocate"');
    expect(page).toContain('async handleLocate(): Promise<boolean>');
    expect(page).toContain('await locationService.recoverPermission()');
    // 被拒绝时给出可理解的提示，而不是静默
    expect(page).toContain('暂时无法打开定位设置');
    expect(template).toContain('locationDenied');
  });
});

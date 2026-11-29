import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { clusterMapItems } from '../../miniprogram/pages/home/home-map-cluster';
import { createStoreMapState } from '../../miniprogram/components/store-map/store-map-state';
import type { MapStoreItem } from '../../miniprogram/components/store-map/types';

function item(id: string, latitude: number, longitude: number): MapStoreItem {
  return {
    id,
    name: `门店${id}`,
    address: `地址${id}`,
    imagePath: '/assets/store.png',
    latitude,
    longitude,
    avatars: [{ id: `blogger-${id}`, name: '博主', avatarPath: '/assets/avatars/visitor.png' }],
    overflowCount: 0
  };
}

/** 广州附近，彼此相距约 1km 左右的一组门店。 */
const NEARBY = [
  item('a', 23.1291, 113.2644),
  item('b', 23.1295, 113.2648),
  item('c', 23.1299, 113.2652)
];
/** 与上面明显分离的一家（约 30km 外）。 */
const FAR = item('z', 23.4, 113.5);

describe('map clustering by scale', () => {
  it('shows fewer displayed items when zoomed out than when zoomed in', () => {
    const items = [...NEARBY, FAR];

    const zoomedOut = clusterMapItems(items, 6);
    const zoomedIn = clusterMapItems(items, 18);

    const displayedOut = zoomedOut.singles.length + zoomedOut.clusters.length;
    const displayedIn = zoomedIn.singles.length + zoomedIn.clusters.length;

    // 核心诉求：比例尺越小，地图上展现的数量越少
    expect(displayedOut).toBeLessThan(displayedIn);
    expect(displayedIn).toBe(items.length);
  });

  it('collapses nearby stores into one cluster when zoomed out', () => {
    const result = clusterMapItems([...NEARBY, FAR], 6);

    const merged = result.clusters.find((cluster) => cluster.count === 3);
    expect(merged).toBeDefined();
    expect(merged?.storeIds.sort()).toEqual(['a', 'b', 'c']);
    // 聚合点位置取质心
    expect(merged?.latitude).toBeCloseTo((23.1291 + 23.1295 + 23.1299) / 3, 6);
    expect(merged?.longitude).toBeCloseTo((113.2644 + 113.2648 + 113.2652) / 3, 6);
  });

  it('never loses a store: every store is either a single or inside a cluster', () => {
    const items = [...NEARBY, FAR];
    [4, 6, 10, 14, 18].forEach((scale) => {
      const result = clusterMapItems(items, scale);
      const covered = [
        ...result.singles.map((single) => single.id),
        ...result.clusters.flatMap((cluster) => cluster.storeIds)
      ].sort();
      expect(covered).toEqual(['a', 'b', 'c', 'z']);
    });
  });

  it('never invents a cluster of one', () => {
    const result = clusterMapItems([...NEARBY, FAR], 6);
    result.clusters.forEach((cluster) => expect(cluster.count).toBeGreaterThan(1));
  });

  it('falls back to plain singles when the scale is invalid', () => {
    expect(clusterMapItems(NEARBY, 0).singles).toHaveLength(3);
    expect(clusterMapItems(NEARBY, 0).clusters).toHaveLength(0);
    expect(clusterMapItems(NEARBY, Number.NaN).singles).toHaveLength(3);
    expect(clusterMapItems(NEARBY, Number.NaN).clusters).toHaveLength(0);
  });

  it('is translation invariant: only relative distance decides clustering', () => {
    // 同一组门店整体平移（例如换城市）不应改变聚合结果
    const shifted = NEARBY.map((store) => item(store.id, store.latitude + 5, store.longitude + 5));

    const original = clusterMapItems(NEARBY, 12);
    const moved = clusterMapItems(shifted, 12);

    expect(moved.clusters.map((cluster) => cluster.count)).toEqual(
      original.clusters.map((cluster) => cluster.count)
    );
    expect(moved.singles).toHaveLength(original.singles.length);
  });
});

describe('cluster markers in the map component state', () => {
  it('numbers cluster markers after store markers and keeps ids resolvable', () => {
    const state = createStoreMapState(NEARBY, '', [{ id: 'c1', latitude: 23.13, longitude: 113.26, count: 3 }]);

    expect(state.markers).toHaveLength(4);
    expect(state.callouts).toHaveLength(3);
    // 聚合点不可直接跳门店详情，因此映射为空
    expect(state.markerStoreIds).toEqual(['a', 'b', 'c', '']);
  });

  /**
   * 2026-10-10 用户要求：「将地图上的计数标去掉影响观感」。
   * 聚合点改为中性小圆点，不得再出现数字标签或「N家」浮层。
   */
  it('renders clusters as plain dots without any count label', async () => {
    const state = createStoreMapState(NEARBY, '', [{ id: 'c1', latitude: 23.13, longitude: 113.26, count: 3 }]);
    const cluster = state.markers[3] as unknown as Record<string, unknown>;

    expect(cluster).not.toHaveProperty('label');
    // 没有数字标就不需要浮层
    expect(cluster).not.toHaveProperty('customCallout');
    // 尺寸小于单店 marker，靠尺寸区分而不是文字
    expect(cluster.width).toBeLessThan(state.markers[0].width as number);

    const [template, styles, component] = await Promise.all([
      readFile('miniprogram/components/store-map/index.wxml', 'utf8'),
      readFile('miniprogram/components/store-map/index.wxss', 'utf8'),
      readFile('miniprogram/components/store-map/index.ts', 'utf8')
    ]);
    expect(template).not.toContain('clusterCallouts');
    expect(template).not.toContain('家<');
    expect(styles).not.toContain('.store-map__cluster-count');
    expect(component).not.toContain('clusterCallouts');
  });

  it('keeps single store markers tappable', () => {
    const state = createStoreMapState([FAR], 'z', []);
    expect(state.markerStoreIds).toEqual(['z']);
    expect(state.selectedStore?.id).toBe('z');
  });
});

describe('home page wiring for full store loading', () => {
  it('requests all stores so the map can cluster them, and limits the list itself', async () => {
    const [page, template, component] = await Promise.all([
      readFile('miniprogram/pages/home/index.ts', 'utf8'),
      readFile('miniprogram/pages/home/index.wxml', 'utf8'),
      readFile('miniprogram/components/store-map/index.ts', 'utf8')
    ]);

    // 服务端单次上限 20 条，地图要全量必须显式请求
    expect(page).toContain('all: true');
    expect(page).toContain('LIST_PAGE_SIZE');
    expect(page).toContain('this.storeCards.slice(0, limit)');
    // 全量门店仍要专门留给地图，不能被列表切片影响
    expect(page).toContain('deriveMapStoreItems(feed.stores, feed.bloggers)');
    expect(page).toContain('clusterMapItems(mapItems');
    expect(template).toContain('clusters="{{mapClusters}}"');
    expect(template).toContain('bind:scale-change="handleMapScaleChange"');
    // 地图必须可自由缩放，否则"按比例尺分级"无从谈起
    expect(component).toContain("triggerEvent('scale-change'");
    const mapTemplate = await readFile('miniprogram/components/store-map/index.wxml', 'utf8');
    expect(mapTemplate).not.toContain('scale="12"');
    expect(mapTemplate).toContain('bindregionchange="handleRegionChange"');
  });

  /**
   * 2026-10-10 体验版实测到的缺陷：「地图进入后卡顿，一次性把所有门店都显示了，
   * 并没有按比例尺显示」。根因是页面把**全量**门店当单店 marker 传进地图，
   * 只把聚合点额外叠加，被聚合掉的门店从未从 marker 列表里移除。
   */
  it('passes only the clustered singles as markers, not every store', async () => {
    const page = await readFile('miniprogram/pages/home/index.ts', 'utf8');

    expect(page).toContain('mapItems: clustered.singles');
    expect(page).toContain('mapClusters: clustered.clusters');
    // 不得再把未聚类的全量列表直接交给地图
    expect(page).not.toContain('mapItems,\n      mapClusters');
    expect(page).not.toMatch(/mapItems:\s*mapItems\b/);
  });

  /**
   * 2026-10-10 体验版实测到的缺陷：「对地图进行缩放操作时地图中心点会刷新至用户所在地」。
   * 根因是页面在缩放回调里回写 `mapScale`，而它绑到了组件的 `initialScale`，
   * 于是每次缩放都会重新应用比例尺/中心。
   */
  it('does not write the live scale back into page data while zooming', async () => {
    const [page, template] = await Promise.all([
      readFile('miniprogram/pages/home/index.ts', 'utf8'),
      readFile('miniprogram/pages/home/index.wxml', 'utf8')
    ]);

    const refresh = page.slice(page.indexOf('refreshMapClusters(scale: number)'));
    const body = refresh.slice(0, refresh.indexOf('handleMapScaleChange'));
    // 缩放过程中不得 setData mapScale
    expect(body).not.toContain('mapScale');
    expect(body).toContain('clusterMapItems');

    // 中心点改为按需归位，而不是持续绑定
    expect(template).toContain('focus-token="{{mapFocusToken}}"');
    expect(page).toContain('focusRequest(');
    expect(page).toContain('mapFocusToken: this.data.mapFocusToken + 1');
  });

  /**
   * 2026-10-10 需求：「门店 - 最新/距离 允许翻页，翻至底部获取下一页」。
   * 数据在 applyHomeFeed 时一次取全，翻页只改变渲染条数。
   */
  it('pages the store list on reach-bottom without refetching', async () => {
    const [page, template, model] = await Promise.all([
      readFile('miniprogram/pages/home/index.ts', 'utf8'),
      readFile('miniprogram/pages/home/index.wxml', 'utf8'),
      readFile('miniprogram/models/store.ts', 'utf8')
    ]);

    // 数据已全量取回，翻页在客户端切条数
    expect(page).toContain('LIST_PAGE_SIZE');
    expect(page).toContain('storeCards: [] as HomeStoreCardItem[]');
    expect(page).toContain('this.storeCards = deriveHomeStoreCards(');
    expect(page).toContain('this.storeCards.slice(0, limit)');
    // 触底加载下一页
    expect(page).toContain('onReachBottom()');
    expect(page).toContain('this.renderCards(nextPage');
    // 地图视图不该触发列表翻页
    expect(page).toContain("this.data.activeView === 'map' || !this.data.hasMoreCards");
    // 底部状态
    expect(template).toContain('hasMoreCards');
    expect(template).toContain('loadingMore');
    // 「最新」翻页必须拿到全部视频，否则翻不出新内容
    expect(page).toContain('allVideos: true');
    expect(model).toContain('allVideos?: boolean');
  });
});

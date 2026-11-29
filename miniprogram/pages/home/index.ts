import { DEFAULT_CITY, TAB_REFRESH_TTL_MS } from '../../config/constants';
import type { MapStoreItem } from '../../components/store-map/types';
import type { Coordinate, StoreQuery } from '../../models/store';
import type { FavoriteEntry, FavoriteStatus } from '../../models/favorite';
import {
  consumeHomeNavigationIntent,
  favoriteEvents,
  type HomeView
} from '../../services/app-events';
import {
  homeFeedCacheStale,
  readHomeFeedCache,
  writeHomeFeedCache
} from '../../services/home-feed-cache';
import { locationService } from '../../services/location-service';
import { readSwrCache, PROFILE_CACHE_KEY } from '../../services/swr-cache';
import { shouldRedirectGuestToProfile, type CachedProfileRecord } from './home-entry-guard';
import { RepositoryError } from '../../services/repositories/errors';
import type { HomeFeed } from '../../services/repositories/contracts';
import { getRepositories } from '../../services/repositories/factory';
import {
  HomeLocationFlow,
  shouldLocateOnMapEntry
} from './home-location-flow';
import { deriveMapStoreItems } from './home-map-state';
import { clusterMapItems, type MapClusterItem } from './home-map-cluster';
import { deriveHomeStoreCards, deriveHomeStores, type HomeStoreCardItem } from './home-state';

interface MapCenter extends Coordinate {
  name: string;
}

interface HomeViewPreferences {
  search: string;
  sort: 'latest' | 'distance';
  scrollTop: number;
}

function createViewPreferences(): Record<HomeView, HomeViewPreferences> {
  return {
    map: { search: '', sort: 'latest', scrollTop: 0 },
    stores: { search: '', sort: 'latest', scrollTop: 0 },
    local: { search: '', sort: 'latest', scrollTop: 0 },
    favorites: { search: '', sort: 'latest', scrollTop: 0 }
  };
}

const viewOptions = [
  { value: 'map', label: '地图' },
  { value: 'stores', label: '门店' },
  { value: 'local', label: '特色' },
  { value: 'favorites', label: '想去' }
];

/**
 * 列表每页渲染的卡片数。
 *
 * 服务端为支持地图的按比例尺聚类而返回**全量**门店（见 `currentQuery()` 的 `all`），
 * 列表则在客户端按页渲染：既满足"翻到底部取下一页"，又避免一次性渲染近百张卡片。
 * 条数与服务端 `pageSize()` 的 20 条上限保持一致。
 */
const LIST_PAGE_SIZE = 20;

/** 地图初始比例尺。地图可自由缩放，缩放后按 regionchange 上报的比例尺重新聚类。 */
const DEFAULT_MAP_SCALE = 12;

/** 聚合网格边长（像素），约等于一个 marker 的占位尺寸。 */
const MAP_CLUSTER_GRID_PX = 64;

function confirmLocationPermissionRecovery(): Promise<boolean> {
  return new Promise((resolve) => {
    wx.showModal({
      title: '开启定位权限',
      content: '模糊定位用于显示大致位置并按距离展示附近门店。',
      confirmText: '去设置',
      cancelText: '暂不',
      success: ({ confirm }) => resolve(confirm),
      fail: () => resolve(false)
    });
  });
}

Page({
  data: {
    activeView: 'stores' as HomeView,
    viewOptions,
    sortOptions: [
      { value: 'latest', label: '最新' },
      { value: 'distance', label: '距离' }
    ],
    sort: 'latest' as 'latest' | 'distance',
    search: '',
    status: 'loading',
    message: '',
    actionLabel: '',
    favoriteFilter: 'want' as FavoriteStatus,
    items: [] as HomeStoreCardItem[],
    /** 是否还有下一页（列表视图触底加载用）。 */
    hasMoreCards: false,
    /** 是否正在加载下一页（用于显示"加载中"）。 */
    loadingMore: false,
    mapItems: [] as MapStoreItem[],
    /** 按当前地图比例尺算出的聚合点；缩放时只更新这一项。 */
    mapClusters: [] as MapClusterItem[],
    mapScale: DEFAULT_MAP_SCALE,
    /** 归位请求序号：递增即让地图把中心移到 focusCenter（仅定位/切视图时递增）。 */
    mapFocusToken: 0,
    mapFocusCenter: { ...DEFAULT_CITY } as Coordinate,
    selectedStoreId: '',
    center: { ...DEFAULT_CITY } as MapCenter,
    origin: null as Coordinate | null,
    locationDenied: false
  },
  requestVersion: 0,
  lastLoadedAt: 0 as number,
  lastFeed: undefined as HomeFeed | undefined,
  /** 全量地图标记（未聚类）。缩放时只对它重算聚合，不重建 feed。 */
  allMapItems: [] as MapStoreItem[],
  /** 当前视图的全部卡片（`applyHomeFeed` 时一次推导），翻页只改渲染条数。 */
  storeCards: [] as HomeStoreCardItem[],
  /** 当前已渲染到第几页。 */
  listPage: 1,
  /**
   * 地图组件上报过的最新比例尺。
   * 故意放在实例字段而不是 `data`：它在缩放过程中会频繁变化，
   * 写进 `data` 会通过 `initialScale` 反复重设地图，造成中心点/比例尺跳动。
   */
  currentMapScale: DEFAULT_MAP_SCALE,
  searchTimer: undefined as ReturnType<typeof setTimeout> | undefined,
  unsubscribeFavorites: undefined as (() => void) | undefined,
  locationFlow: undefined as HomeLocationFlow | undefined,
  viewPreferences: createViewPreferences(),

  onLoad() {
    // 未登录用户冷启动不落在「主页」，改落「我的」并提示登录（见 maybeRedirectGuestToProfile）。
    if (this.maybeRedirectGuestToProfile()) return;
    this.locationFlow = new HomeLocationFlow({
      locate: () => locationService.locate(),
      recoverPermission: () => locationService.recoverPermission(),
      confirmPermissionRecovery: confirmLocationPermissionRecovery
    });
    this.unsubscribeFavorites = favoriteEvents.on(() => void this.loadStores(false));
  },

  /**
   * 冷启动时若本地没有已登录的资料缓存，则跳到「我的」页引导登录。
   *
   * - 判定用同步读缓存（`PROFILE_CACHE_KEY`）：避免等云函数导致主页内容先闪一下。
   * - 只在冷启动发生（本方法仅由 `onLoad` 调用）；从别的 Tab 切回「主页」不受影响。
   * - 分享/扫码直达详情页不经过本页，因此不会被拦截。
   * - 提示为轻量 toast，不弹模态框，避免反复打扰已拒绝登录的用户。
   */
  maybeRedirectGuestToProfile(): boolean {
    const cached = readSwrCache<CachedProfileRecord>(PROFILE_CACHE_KEY);
    if (!shouldRedirectGuestToProfile(cached)) return false;
    wx.switchTab({
      url: '/pages/profile/index',
      fail: () => wx.showToast({ title: '请到「我的」页登录', icon: 'none' })
    });
    wx.showToast({ title: '登录后可同步收藏与关注', icon: 'none' });
    return true;
  },

  onShow() {
    const intendedView = consumeHomeNavigationIntent();
    if (intendedView) {
      this.switchView(intendedView);
      return;
    }
    const loadedAt = this.lastLoadedAt;
    const sessionStale = !loadedAt || Date.now() - loadedAt > TAB_REFRESH_TTL_MS;
    if (!sessionStale) return;
    const cached = readHomeFeedCache(this.currentQuery());
    if (cached) {
      // 冷启动先渲染缓存，缓存过期时再静默刷新
      this.applyHomeFeed(cached);
      this.lastLoadedAt = Date.now();
      if (homeFeedCacheStale(this.currentQuery())) void this.loadStores(false);
      return;
    }
    void this.loadStores(!loadedAt);
  },

  onUnload() {
    this.requestVersion += 1;
    this.locationFlow?.dispose();
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.unsubscribeFavorites?.();
  },

  onShareAppMessage() {
    return {
      title: '发现身边好店',
      path: '/pages/home/index',
    };
  },

  onShareTimeline() {
    return {
      title: '发现身边好店',
    };
  },

  onPageScroll(event: WechatMiniprogram.Page.IPageScrollOption) {
    this.viewPreferences[this.data.activeView].scrollTop = event.scrollTop;
  },

  switchView(view: HomeView) {
    if (view !== 'map') this.locationFlow?.invalidate();
    const preferences = this.viewPreferences[view];
    const sort = preferences.sort === 'distance' && !this.data.origin ? 'latest' : preferences.sort;
    if (sort !== preferences.sort) this.viewPreferences[view].sort = sort;
    this.setData({
      activeView: view,
      search: preferences.search,
      sort,
      // 进入地图时归位一次；地图渲染后用户可自由平移缩放，不会被后续重算拉回
      ...(view === 'map' ? this.focusRequest(this.data.center) : {})
    });
    void this.loadStores().then(() => {
      wx.pageScrollTo({ scrollTop: preferences.scrollTop, duration: 0 });
    });
  },

  currentQuery(): StoreQuery {
    return {
      search: this.data.search,
      sort: this.data.sort,
      // 地图要全量门店才能按比例尺分级聚类；列表在客户端按页渲染。
      all: true,
      // 「最新」的卡片由「门店 × 视频」展开，只取首屏门店的视频会让翻页翻不出新内容
      allVideos: true,
      ...(this.data.origin ? { origin: this.data.origin } : {})
    };
  },

  applyHomeFeed(feed: HomeFeed) {
    this.lastFeed = feed;
    // 兼容旧缓存：无 favoriteStatuses 时按「想去」补齐
    const favorites: FavoriteEntry[] = feed.favoriteStatuses
      ?? feed.favoriteStoreIds.map((storeId) => ({ storeId, status: 'want' as const }));
    const selected = deriveHomeStores(feed.stores, this.data.activeView, favorites, this.data.favoriteFilter);
    const visitVideos = this.data.activeView === 'stores' && this.data.sort === 'latest' ? feed.videos : [];
    // 一次推导出本视图的全部卡片，之后翻页只是改变渲染条数（无需再请求云端）
    this.storeCards = deriveHomeStoreCards(
      selected,
      this.data.activeView,
      favorites,
      feed.bloggers,
      visitVideos,
      this.data.sort,
      this.data.origin ?? undefined
    );
    const mapItems = deriveMapStoreItems(feed.stores, feed.bloggers);
    this.allMapItems = mapItems;
    const clustered = clusterMapItems(mapItems, this.data.mapScale, MAP_CLUSTER_GRID_PX);
    this.renderCards(1, {
      // 关键：被聚合掉的门店必须从 marker 列表里移除，否则等于没聚类
      // （既一次性渲染全部 marker 造成卡顿，也无从体现比例尺差异）。
      mapItems: clustered.singles,
      mapClusters: clustered.clusters
    });
  },

  /**
   * 渲染到第 `page` 页（每页 `LIST_PAGE_SIZE` 条）。
   *
   * 数据在 `applyHomeFeed` 时已一次取全，翻页只改变渲染条数：
   * 既满足「翻到底部取下一页」，又避免每次翻页多一次云调用；
   * 同时 `setData` 只发送当前累计的卡片，不会一次性渲染近百张卡片。
   */
  renderCards(page: number, extra: Record<string, unknown> = {}) {
    const total = this.storeCards.length;
    const limit = Math.max(1, page) * LIST_PAGE_SIZE;
    const items = this.storeCards.slice(0, limit);
    const hasMore = items.length < total;
    this.listPage = page;
    const isMap = this.data.activeView === 'map';
    const emptyLabel = this.data.favoriteFilter === 'visited' ? '还没有去过的门店' : '还没有想去的门店';
    this.setData({
      ...extra,
      status: total || isMap ? 'ready' : 'empty',
      message: total ? '' : isMap ? '' : this.data.activeView === 'favorites' ? emptyLabel : '没有找到符合条件的门店',
      actionLabel: total ? '' : isMap ? '' : this.data.activeView === 'favorites' ? '去逛门店' : '清除搜索',
      items,
      hasMoreCards: hasMore,
      ...(isMap ? {} : { loadingMore: false })
    });
  },

  /** 触底加载下一页（仅列表视图有意义）。 */
  onReachBottom() {
    if (this.data.activeView === 'map' || !this.data.hasMoreCards) return;
    const nextPage = this.listPage + 1;
    const moreAfterThat = nextPage * LIST_PAGE_SIZE < this.storeCards.length;
    this.renderCards(nextPage, { loadingMore: moreAfterThat });
  },

  /**
   * 缩放引起比例尺变化时只重算聚合点，不重建整份 feed。
   *
   * 注意：这里**不再回写 `mapScale`**。`mapScale` 只作为地图首次渲染的比例尺，
   * 若在缩放过程中回写，会通过组件的 `initialScale` 把比例尺重新应用，
   * 表现为"缩放时地图跳回原来的中心/比例尺"。
   */
  refreshMapClusters(scale: number) {
    const clustered = clusterMapItems(this.allMapItems, scale, MAP_CLUSTER_GRID_PX);
    this.setData({ mapItems: clustered.singles, mapClusters: clustered.clusters });
  },

  handleMapScaleChange(event: WechatMiniprogram.CustomEvent<{ scale: number }>) {
    const scale = event.detail?.scale;
    if (typeof scale !== 'number' || scale <= 0 || scale === this.currentMapScale) return;
    this.currentMapScale = scale;
    this.refreshMapClusters(scale);
  },

  handleFavoriteFilter(event: WechatMiniprogram.TouchEvent) {
    const filter = event.currentTarget.dataset.filter;
    if (filter !== 'want' && filter !== 'visited') return;
    if (filter === this.data.favoriteFilter) return;
    this.setData({ favoriteFilter: filter });
    if (this.lastFeed) {
      this.applyHomeFeed(this.lastFeed);
    } else {
      void this.loadStores(false);
    }
  },

  async handleToggleFavoriteStatus(
    event: WechatMiniprogram.CustomEvent<{ storeId: string; status: FavoriteStatus }>
  ) {
    try {
      await getRepositories().favorites.setFavoriteStatus(event.detail.storeId, event.detail.status);
    } catch {
      wx.showToast({ title: '操作失败，请重试', icon: 'none' });
    }
  },

  async loadStores(showLoading = true) {
    const requestVersion = ++this.requestVersion;
    if (showLoading) this.setData({ status: 'loading', message: '', actionLabel: '' });
    const repositories = getRepositories();
    const query = this.currentQuery();
    try {
      const feed = await repositories.catalog.getHomeFeed(query);
      if (requestVersion !== this.requestVersion) return;
      writeHomeFeedCache(query, feed);
      this.applyHomeFeed(feed);
      this.lastLoadedAt = Date.now();
    } catch (error) {
      if (requestVersion !== this.requestVersion) return;
      const message = error instanceof RepositoryError ? error.message : '数据加载失败，请重试';
      this.setData({ status: 'error', message, actionLabel: '重试' });
      this.lastLoadedAt = Date.now();
    }
  },

  handleViewChange(event: WechatMiniprogram.TouchEvent) {
    const view = event.currentTarget.dataset.view;
    if (view === 'map' || view === 'stores' || view === 'local' || view === 'favorites') {
      const locateOnEntry = shouldLocateOnMapEntry(this.data.activeView, view);
      this.switchView(view);
      if (locateOnEntry) void this.handleLocate();
    }
  },

  handleSearch(event: WechatMiniprogram.Input) {
    const search = event.detail.value;
    this.viewPreferences[this.data.activeView].search = search;
    this.setData({ search });
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => void this.loadStores(), 250);
  },

  async handleSortChange(event: WechatMiniprogram.CustomEvent<{ value: 'latest' | 'distance' }>) {
    const value = event.detail.value;
    this.viewPreferences[this.data.activeView].sort = value;
    this.setData({ sort: value });
    if (value === 'distance' && !this.data.origin) {
      const located = await this.handleLocate();
      if (located) return; // handleLocate 已在 located 分支按距离静默刷新
      this.viewPreferences[this.data.activeView].sort = 'latest';
      this.setData({ sort: 'latest' });
      wx.showToast({ title: '按距离排序需要定位，已切换为最新', icon: 'none' });
    }
    void this.loadStores();
  },

  async handleFavorite(event: WechatMiniprogram.CustomEvent<{ storeId: string; favorite: boolean }>) {
    try {
      await getRepositories().favorites.setFavorite(event.detail.storeId, event.detail.favorite);
    } catch {
      wx.showToast({ title: '收藏保存失败，请重试', icon: 'none' });
    }
  },

  handleStoreSelect(event: WechatMiniprogram.CustomEvent<{ storeId: string; bloggerId?: string }>) {
    const bloggerQuery = event.detail.bloggerId
      ? `&bloggerId=${encodeURIComponent(event.detail.bloggerId)}`
      : '';
    wx.navigateTo({
      url: `/pages/store-detail/index?id=${encodeURIComponent(event.detail.storeId)}${bloggerQuery}`
    });
  },

  /** 卡片上的博主信息区点击：跳转该博主主页，不进入门店详情。 */
  handleBloggerTap(event: WechatMiniprogram.CustomEvent<{ bloggerId: string }>) {
    const bloggerId = event.detail.bloggerId;
    if (!bloggerId) return;
    wx.navigateTo({
      url: `/pages/blogger-detail/index?id=${encodeURIComponent(bloggerId)}`
    });
  },

  handleMapSelect(event: WechatMiniprogram.CustomEvent<{ storeId: string }>) {
    this.setData({ selectedStoreId: event.detail.storeId });
  },

  async handleLocate(): Promise<boolean> {
    const result = await this.locationFlow?.request(this.data.locationDenied);
    if (!result || result.status === 'ignored' || result.status === 'cancelled') return false;

    if (result.status === 'located') {
      this.setData({
        origin: result.origin,
        center: { name: '大致位置', ...result.origin },
        ...this.focusRequest(result.origin),
        locationDenied: false
      });
      if (this.data.sort === 'distance') await this.loadStores(false);
      return true;
    }

    if (result.status === 'denied') {
      this.setData({
        origin: null,
        center: { ...DEFAULT_CITY },
        ...this.focusRequest(DEFAULT_CITY),
        locationDenied: true
      });
      wx.showToast({ title: '已使用默认城市广州', icon: 'none' });
      return false;
    }

    this.setData({ origin: null, center: { ...DEFAULT_CITY }, ...this.focusRequest(DEFAULT_CITY) });
    wx.showToast({ title: '暂时无法定位', icon: 'none' });
    return false;
  },

  /**
   * 构造一次归位请求。
   *
   * 中心点不持续绑定在地图上（否则缩放/平移时会被拉回），只有在用户
   * 明确要求"回到某处"（定位成功、改用默认城市、切换到地图）时才递增序号。
   */
  focusRequest(center: Coordinate) {
    return {
      mapFocusToken: this.data.mapFocusToken + 1,
      mapFocusCenter: { ...center }
    };
  },

  handleUseDefaultCity() {
    this.setData({
      center: { ...DEFAULT_CITY },
      ...this.focusRequest(DEFAULT_CITY),
      locationDenied: false
    });
  },

  handleStateAction() {
    if (this.data.status === 'empty' && this.data.activeView === 'favorites') {
      this.switchView('stores');
      return;
    } else if (this.data.status === 'empty') {
      this.viewPreferences[this.data.activeView].search = '';
      this.setData({ search: '' });
    }
    void this.loadStores();
  }
});

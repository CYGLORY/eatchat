import type { Blogger } from '../../models/blogger';
import type { Store } from '../../models/store';
import type { Coordinate } from '../../models/store';
import type { VisitVideo } from '../../models/visit-video';
import { favoriteEvents, followEvents } from '../../services/app-events';
import { getAuthService } from '../../services/auth-service';
import { locationService } from '../../services/location-service';
import { RepositoryError } from '../../services/repositories/errors';
import { getRepositories } from '../../services/repositories/factory';
import { distanceMeters } from '../../services/distance';
import { minRegionLabel } from '../../utils/format';
import {
  buildBloggerStoreCards,
  deriveBloggerSpots,
  getBloggerDisplay,
  type BloggerStoreCard
} from '../bloggers/blogger-state';
import type { MapStoreItem } from '../../components/store-map/types';

type Tab = 'list' | 'nearby' | 'map';

interface Stats {
  followers: number;
  cityCount: number;
  visitCount: number;
}

interface MapCenter extends Coordinate {
  name: string;
}

Page({
  data: {
    status: 'loading',
    message: '',
    blogger: null as Blogger | null,
    spots: [] as string[],
    items: [] as BloggerStoreCard[],
    filteredItems: [] as BloggerStoreCard[],
    mapItems: [] as MapStoreItem[],
    search: '',
    activeTab: 'list' as Tab,
    stats: { followers: 0, cityCount: 0, visitCount: 0 } as Stats,
    mapCenter: { name: '当前城市', latitude: 23.1291, longitude: 113.2644 } as MapCenter,
    origin: null as Coordinate | null,
    locationDenied: false,
    locating: false,
    selectedStoreId: '',
    following: false,
    followBusy: false,
    loginAvailable: false,
    /** 服务端确认的登录态；只有它为 false 时才需要提示登录 */
    authenticated: false
  },
  storeId: '',
  bloggerId: '',
  allItems: [] as BloggerStoreCard[],
  /** 该博主的已发布门店（地图中心回退与重算用，不参与渲染） */
  allStores: [] as Store[],
  searchTimer: undefined as ReturnType<typeof setTimeout> | undefined,
  requestVersion: 0,
  lastLoadedAt: 0 as number,
  unsubscribeFavorites: undefined as (() => void) | undefined,
  unsubscribeFollows: undefined as (() => void) | undefined,

  onLoad(options: Record<string, string | undefined>) {
    this.bloggerId = options.id ? decodeURIComponent(options.id) : '';
    if (!this.bloggerId) {
      this.setData({ status: 'error', message: '博主参数无效' });
      return;
    }
    this.unsubscribeFavorites = favoriteEvents.on(() => void this.loadBlogger(false));
    this.unsubscribeFollows = followEvents.on((event) => {
      if (event.bloggerId !== this.bloggerId) return;
      this.setData({ following: event.following });
    });
    // 必须在运行时取：模块级导出的 authService 是加载时求值的常量，
    // 云模式的 repository 注入发生在其后，直接用常量会永久拿到 DisabledAuthService。
    this.setData({ loginAvailable: getAuthService().isAvailable() });
    void this.loadLoginState();
    void this.loadFollowState();
    void this.loadBlogger();
  },

  onUnload() {
    this.requestVersion += 1;
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.unsubscribeFavorites?.();
    this.unsubscribeFollows?.();
  },

  /**
   * 读取服务端确认的登录态。
   * 只看 loginAvailable（云模式是否支持登录）是不够的——已登录用户也会被反复要求登录，
   * 因此这里以 profile 返回的 authenticated 为准；读取失败时保守视为未登录。
   */
  async loadLoginState() {
    if (!this.data.loginAvailable) return;
    try {
      const { profile } = await getRepositories().profile.getProfileFeed();
      this.setData({ authenticated: profile.authenticated });
    } catch {
      this.setData({ authenticated: false });
    }
  },

  /** 读取关注态；未登录或云端不可用时静默保持未关注，不阻塞页面。 */
  async loadFollowState() {
    try {
      const followed = await getRepositories().follows.listFollowingBloggerIds();
      this.setData({ following: followed.includes(this.bloggerId) });
    } catch {
      this.setData({ following: false });
    }
  },

  onShareAppMessage() {
    return {
      title: '发现身边好店',
      path: `/pages/blogger-detail/index?id=${this.bloggerId}`,
    };
  },

  onShareTimeline() {
    return {
      title: '发现身边好店',
      query: `id=${this.bloggerId}`,
    };
  },

  async loadBlogger(showLoading = true) {
    const requestVersion = ++this.requestVersion;
    if (showLoading) this.setData({ status: 'loading', message: '' });
    try {
      const feed = await getRepositories().catalog.getBloggerDetail(this.bloggerId);
      if (requestVersion !== this.requestVersion) return;
      const { blogger, stores, videos, favoriteStoreIds } = feed;
      const display = getBloggerDisplay(blogger);
      const items = buildBloggerStoreCards(blogger, videos, stores, favoriteStoreIds);
      const stats = computeStats(blogger, videos, stores);
      const mapItems = toMapItems(items, blogger);
      const spots = deriveBloggerSpots(blogger, stores);
      this.allItems = items;
      this.allStores = stores;
      const mapCenter = this.pickMapCenter(stores);
      this.setData({
        status: 'ready',
        blogger,
        ...display,
        spots,
        stats,
        items,
        filteredItems: items,
        mapItems,
        mapCenter,
        selectedStoreId: this.data.selectedStoreId || ''
      });
      this.lastLoadedAt = Date.now();
    } catch (error) {
      if (requestVersion !== this.requestVersion) return;
      const message = error instanceof RepositoryError ? error.message : '博主加载失败，请重试';
      this.setData({ status: 'error', message });
      this.lastLoadedAt = Date.now();
    }
  },

  pickMapCenter(stores: readonly Store[], explicitOrigin?: Coordinate | null): MapCenter {
    // 默认以用户当前模糊定位为中心；未授权或定位失败时回退到首个门店，再回退到默认城市。
    const origin = explicitOrigin === undefined ? this.data.origin : explicitOrigin;
    if (origin) {
      return { name: '我的位置', latitude: origin.latitude, longitude: origin.longitude };
    }
    if (stores.length === 0) {
      return { name: '当前城市', latitude: 23.1291, longitude: 113.2644 };
    }
    const center = stores[0];
    return { name: minRegionLabel(center.cityName), latitude: center.latitude, longitude: center.longitude };
  },

  /**
   * 进入地图时请求一次模糊定位，成功则以当前位置为中心。
   * 未授权/失败时保持首店中心，并提示一次；用户可点地图上的定位按钮重试。
   */
  async locateForMap() {
    if (this.data.locating || this.data.origin) return;
    this.setData({ locating: true });
    const requestVersion = this.requestVersion;
    try {
      const origin = await locationService.locate();
      if (requestVersion !== this.requestVersion) return;
      this.setData({ origin, locationDenied: false, mapCenter: this.pickMapCenter(this.allStores, origin) });
    } catch {
      if (requestVersion !== this.requestVersion) return;
      this.setData({ locationDenied: true });
      wx.showToast({ title: '未获得定位，暂显示已收录门店位置', icon: 'none' });
    } finally {
      if (requestVersion === this.requestVersion) this.setData({ locating: false });
    }
  },

  /** 地图上的定位按钮：已授权直接重新定位；此前被拒绝则先引导用户去设置开启。 */
  async handleLocate(): Promise<boolean> {
    if (this.data.locating) return false;
    if (this.data.locationDenied && !this.data.origin) {
      try {
        const enabled = await locationService.recoverPermission();
        if (!enabled) return false;
        this.setData({ locationDenied: false });
      } catch {
        wx.showToast({ title: '暂时无法打开定位设置', icon: 'none' });
        return false;
      }
    }
    await this.locateForMap();
    return this.data.origin !== null;
  },

  /** 关注 / 取关：只有服务端确认未登录时才提示登录，写入失败回滚并提示。 */
  async handleFollowTap() {
    if (this.data.followBusy || !this.bloggerId) return;
    if (this.data.following) {
      await this.applyFollowing(false, '已取消关注');
      return;
    }
    // 已登录（服务端 authenticated 为 true）直接关注，不弹登录；
    // 未登录则先确认一次；loginAvailable 为 false 表示本地模式，不支持登录。
    if (!this.data.authenticated) {
      if (!this.data.loginAvailable) return;
      if (!await this.ensureLoggedIn()) return;
    }
    await this.applyFollowing(true, '已关注');
  },

  /** 关注需要登录态；用户拒绝时不做任何写入，也不反复弹窗。 */
  async ensureLoggedIn(): Promise<boolean> {
    const confirmed = await new Promise<boolean>((resolve) => {
      wx.showModal({
        title: '需要登录',
        content: '关注博主需要先使用微信登录，是否现在登录？',
        confirmText: '去登录',
        cancelText: '暂不',
        success: ({ confirm }) => resolve(confirm),
        fail: () => resolve(false)
      });
    });
    if (!confirmed) return false;
    try {
      await getAuthService().beginLogin();
      // 登录成功后记住状态，后续点击不再重复提示
      this.setData({ authenticated: true });
      return true;
    } catch {
      wx.showToast({ title: '登录未完成，请重试', icon: 'none' });
      return false;
    }
  },

  async applyFollowing(following: boolean, successTitle: string) {
    this.setData({ followBusy: true, following });
    try {
      await getRepositories().follows.setFollowing(this.bloggerId, following);
      wx.showToast({ title: successTitle, icon: 'none' });
    } catch {
      this.setData({ following: !following });
      wx.showToast({ title: following ? '关注失败，请重试' : '取消关注失败，请重试', icon: 'none' });
    } finally {
      this.setData({ followBusy: false });
    }
  },

  handleSearch(event: WechatMiniprogram.Input) {
    const value = event.detail.value;
    this.setData({ search: value });
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.applyFilters(), 200);
  },

  handleTabChange(event: WechatMiniprogram.TouchEvent) {
    const tab = event.currentTarget.dataset.tab;
    if (tab !== 'list' && tab !== 'nearby' && tab !== 'map') return;
    this.setData({ activeTab: tab as Tab });
    if (tab === 'nearby') {
      void this.enableNearby();
      return;
    }
    this.applyFilters();
    // 进入地图时按当前模糊定位居中（失败则保持首店中心）
    if (tab === 'map') void this.locateForMap();
  },

  async enableNearby() {
    try {
      const origin = await locationService.locate();
      this.setData({ origin });
      this.applyFilters();
    } catch {
      // 拒绝/失败时保持默认顺序
    }
  },

  applyFilters() {
    const { search, activeTab, origin } = this.data;
    const items = this.allItems;
    let filtered = items.filter((item: BloggerStoreCard) => {
      if (!search) return true;
      const haystack = `${item.store.name} ${item.store.cityName} ${item.store.category}`.toLowerCase();
      return haystack.includes(search.trim().toLowerCase());
    });
    if (activeTab === 'nearby' && origin) {
      filtered = [...filtered]
        .map((item: BloggerStoreCard) => ({
          ...item,
          distanceLabel: formatDistance(distanceMeters(origin, item.store))
        }))
        .sort((a, b) => distanceMeters(origin, a.store) - distanceMeters(origin, b.store));
    } else {
      filtered = filtered.map((item: BloggerStoreCard) => ({ ...item, distanceLabel: '' }));
    }
    // 地图视图需要跟随定位结果重算中心（进入地图时会异步取模糊定位）
    const center = this.pickMapCenter(this.allStores, origin);
    this.setData({
      filteredItems: filtered,
      mapCenter: activeTab === 'map' ? center : this.data.mapCenter
    });
  },

  handleStoreSelect(event: WechatMiniprogram.CustomEvent<{ storeId: string; bloggerId?: string }>) {
    const bloggerId = event.detail.bloggerId || this.bloggerId;
    wx.navigateTo({
      url: `/pages/store-detail/index?id=${encodeURIComponent(event.detail.storeId)}&bloggerId=${encodeURIComponent(bloggerId)}`,
      fail: () => wx.showToast({ title: '暂时无法打开门店', icon: 'none' })
    });
  },

  handleMapSelect(event: WechatMiniprogram.CustomEvent<{ storeId: string }>) {
    this.setData({ selectedStoreId: event.detail.storeId });
  },

  async handleFavorite(event: WechatMiniprogram.CustomEvent<{ storeId: string; favorite: boolean }>) {
    try {
      await getRepositories().favorites.setFavorite(event.detail.storeId, event.detail.favorite);
    } catch {
      wx.showToast({ title: '收藏保存失败，请重试', icon: 'none' });
    }
  }
});

function computeStats(
  blogger: Blogger,
  videos: readonly VisitVideo[],
  stores: readonly Store[]
): Stats {
  const followers = blogger.followerCount ?? 0;
  const cityCount = new Set(
    stores
      .filter((store) => store.status === 'published')
      .map((store) => minRegionLabel(store.cityName))
  ).size;
  // 探店 = 该博主实际关联的已发布门店数（随门店关联实时变化）
  const visitCount = stores.filter((store) => store.status === 'published').length;
  return { followers, cityCount, visitCount };
}

function toMapItems(items: readonly BloggerStoreCard[], blogger: Blogger): MapStoreItem[] {
  return items.map((item) => ({
    id: item.store.id,
    name: item.store.name,
    address: item.store.address,
    imagePath: item.store.imagePath,
    latitude: item.store.latitude,
    longitude: item.store.longitude,
    avatars: [
      { id: blogger.id, name: blogger.name, avatarPath: blogger.avatarPath }
    ],
    overflowCount: 0
  }));
}

function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)}m`;
  return `${(meters / 1000).toFixed(1).replace(/\.0$/, '')}km`;
}

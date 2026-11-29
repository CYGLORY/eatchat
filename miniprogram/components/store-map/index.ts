import {
  createStoreMapState,
  resolveStoreId,
  type MapCalloutView,
  type MapClusterInput,
  type StoreMapState
} from './store-map-state';
import {
  FALLBACK_BLOGGER_AVATAR_PATH,
  type MapStoreItem
} from './types';

/** 组件实例上的非 data 字段（与项目既有隐私组件同样的声明方式）。 */
interface StoreMapInstance {
  /** 上次上报的比例尺，用于抑制拖动地图时的重复上报。 */
  lastReportedScale: number;
  /** 上次已应用的归位请求序号，避免重复归位。 */
  appliedFocusToken: number;
  triggerEvent(name: string, detail?: Record<string, unknown>): void;
  /** 由 methods 提供；观察器通过实例访问，故显式声明。 */
  setCenter(center: { latitude: number; longitude: number }): void;
}

Component({
  properties: {
    items: { type: Array, value: [] },
    /**
     * 聚合点（由页面按当前比例尺算好传入）。组件不自己聚类，
     * 以免在滚动/缩放时把重算成本压在组件内部。
     */
    clusters: { type: Array, value: [] },
    latitude: { type: Number, value: 23.1291 },
    longitude: { type: Number, value: 113.2644 },
    /** 首次渲染的比例尺。地图可自由缩放，缩放后由 regionchange 上报。 */
    initialScale: { type: Number, value: 12 },
    /**
     * 归位请求：`focusToken` 变化时把地图中心移到 `focusLatitude`/`focusLongitude`。
     *
     * 中心点采用**按需归位**而不是持续绑定：若把中心点一直绑在 data 上，
     * 每次聚合重算（缩放）都可能把地图拉回原点，用户无法平移查看。
     * 只有在用户点定位、或显式请求回到某处时才递增 `focusToken`。
     */
    focusToken: { type: Number, value: 0 },
    focusLatitude: { type: Number, value: 23.1291 },
    focusLongitude: { type: Number, value: 113.2644 },
    selectedStoreId: { type: String, value: '' }
  },
  data: {
    markers: [] as StoreMapState['markers'],
    callouts: [] as MapCalloutView[],
    markerStoreIds: [] as string[],
    selectedStore: null as MapStoreItem | null
  },
  observers: {
    'items, clusters, selectedStoreId'(
      items: MapStoreItem[],
      clusters: MapClusterInput[],
      selectedStoreId: string
    ) {
      this.setData(createStoreMapState(items, selectedStoreId, clusters));
    },
    'focusToken, focusLatitude, focusLongitude'(token: number, latitude: number, longitude: number) {
      const self = this as unknown as StoreMapInstance;
      if (token === self.appliedFocusToken) return;
      self.appliedFocusToken = token;
      self.setCenter({ latitude, longitude });
    }
  },
  methods: {
    /** 用地图上下文移动中心，而不是改属性，避免与用户手势互相打架。 */
    setCenter(center: { latitude: number; longitude: number }) {
      wx.createMapContext('storeMapCanvas', this).moveToLocation({
        latitude: center.latitude,
        longitude: center.longitude,
        fail: () => { /* 归位失败不影响其余功能 */ }
      });
    },
    handleLocate() {
      this.triggerEvent('locate');
    },
    /**
     * 上报当前比例尺，供页面重新聚类。
     * 只在缩放真正变化时上报，避免拖动地图时反复触发。
     */
    handleRegionChange(event: WechatMiniprogram.RegionChange) {
      if (event.type !== 'end') return;
      const detail = event.detail as { scale?: number };
      const scale = detail?.scale;
      const self = this as unknown as StoreMapInstance;
      if (typeof scale !== 'number' || scale === self.lastReportedScale) return;
      self.lastReportedScale = scale;
      self.triggerEvent('scale-change', { scale });
    },
    emitStoreSelection(markerId: number) {
      const storeId = resolveStoreId(this.data.markerStoreIds, markerId);
      if (storeId) this.triggerEvent('select-store', { storeId });
    },
    handleMarkerTap(event: WechatMiniprogram.MarkerTap) {
      this.emitStoreSelection(event.detail.markerId);
    },
    handleCalloutTap(event: WechatMiniprogram.CalloutTap) {
      this.emitStoreSelection(event.detail.markerId);
    },
    handleAvatarError(event: WechatMiniprogram.CustomEvent) {
      const calloutIndex = Number(event.currentTarget.dataset.calloutIndex);
      const avatarIndex = Number(event.currentTarget.dataset.avatarIndex);
      const avatar = this.data.callouts[calloutIndex]?.avatars[avatarIndex];
      if (!avatar || avatar.avatarPath === FALLBACK_BLOGGER_AVATAR_PATH) return;
      this.setData({
        [`callouts[${calloutIndex}].avatars[${avatarIndex}].avatarPath`]:
          FALLBACK_BLOGGER_AVATAR_PATH
      });
    },
    handleOpenStore() {
      if (this.data.selectedStore) {
        this.triggerEvent('open-store', { storeId: this.data.selectedStore.id });
      }
    }
  }
});

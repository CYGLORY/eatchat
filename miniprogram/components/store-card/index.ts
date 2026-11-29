import type { Store } from '../../models/store';
import { minRegionLabel } from '../../utils/format';

Component({
  properties: {
    store: { type: Object, value: null },
    priceLabel: { type: String, value: '' },
    bloggerName: { type: String, value: '' },
    bloggerId: { type: String, value: '' },
    /** 博主头像；与 bloggerName/bloggerId 一起构成可点击的博主信息区 */
    bloggerAvatarPath: { type: String, value: '' },
    favorite: { type: Boolean, value: false },
    /** 收藏状态：'' | 'want' | 'visited' */
    status: { type: String, value: '' },
    /** 是否显示「标记已去 / 改回想去」按钮（仅想去视图） */
    statusToggle: { type: Boolean, value: false },
    coverPath: { type: String, value: '' },
    distanceLabel: { type: String, value: '' }
  },
  data: {
    cityLabel: '',
    coverBroken: false,
    bloggerAvatarBroken: false
  },
  observers: {
    store(store: Store | null) {
      this.setData({ cityLabel: store?.cityName ? minRegionLabel(store.cityName) : '' });
    },
    coverPath() {
      this.setData({ coverBroken: false });
    },
    bloggerAvatarPath() {
      this.setData({ bloggerAvatarBroken: false });
    }
  },
  methods: {
    handleCoverError() {
      this.setData({ coverBroken: true });
    },
    handleBloggerAvatarError() {
      this.setData({ bloggerAvatarBroken: true });
    },
    /**
     * 博主信息区点击：只跳转博主主页，不触发门店详情。
     * 由 WXML 的 catchtap 绑定，阻止冒泡到卡片根节点的 handleSelect。
     */
    handleBloggerTap() {
      if (!this.data.bloggerId) return;
      this.triggerEvent('blogger-tap', { bloggerId: this.data.bloggerId });
    },
    handleSelect() {
      const store = this.data.store as Store | null;
      if (store) {
        this.triggerEvent('select', {
          storeId: store.id,
          ...(this.data.bloggerId ? { bloggerId: this.data.bloggerId } : {})
        });
      }
    },
    handleFavorite() {
      const store = this.data.store as Store | null;
      if (store) {
        this.triggerEvent('favorite', { storeId: store.id, favorite: !this.data.favorite });
      }
    },
    handleToggleStatus() {
      const store = this.data.store as Store | null;
      if (!store) return;
      const next = this.data.status === 'visited' ? 'want' : 'visited';
      this.triggerEvent('toggle-status', { storeId: store.id, status: next });
    }
  }
});

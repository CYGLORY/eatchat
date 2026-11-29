import { getRepositories } from '../../services/repositories/factory';

Component({
  properties: {
    storeId: { type: String, value: '' },
    favorite: { type: Boolean, value: false },
    compact: { type: Boolean, value: false }
  },
  data: { pending: false },
  methods: {
    async handleToggle() {
      if (this.data.pending || !this.data.storeId) {
        return;
      }
      const nextFavorite = !this.data.favorite;
      this.setData({ pending: true });
      try {
        await getRepositories().favorites.setFavorite(this.data.storeId, nextFavorite);
        this.triggerEvent('change', { storeId: this.data.storeId, favorite: nextFavorite });
      } catch {
        wx.showToast({ title: '收藏保存失败，请重试', icon: 'none' });
      } finally {
        this.setData({ pending: false });
      }
    }
  }
});

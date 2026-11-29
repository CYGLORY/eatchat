import type { Blogger } from '../../models/blogger';
import { TAB_REFRESH_TTL_MS } from '../../config/constants';
import { RepositoryError } from '../../services/repositories/errors';
import {
  readSwrCache,
  writeSwrCache,
  isSwrCacheStale,
  BLOGGERS_CACHE_KEY,
  type BloggersCacheData
} from '../../services/swr-cache';
import { getRepositories } from '../../services/repositories/factory';
import { consumeBloggersFollowFilterIntent } from '../../services/app-events';
import { formatUpdatedAt } from '../../utils/format';
import { deriveBloggerView, getBloggerDisplay } from './blogger-state';

interface BloggerCardItem {
  id: string;
  blogger: Blogger;
  updateLabel: string;
  bioLabel: string;
  followerLabel: string;
  regionsLabel: string;
}

/** 「我的关注」筛选：只影响列表呈现，不改变排序。 */
type FollowFilter = 'all' | 'following';

Page({
  data: {
    search: '',
    followFilter: 'all' as FollowFilter,
    followedBloggerIds: [] as string[],
    status: 'loading',
    message: '',
    items: [] as BloggerCardItem[]
  },
  requestVersion: 0,
  lastLoadedAt: 0 as number,
  /** 未经关注筛选的完整卡片列表（关注筛选只做本地过滤，不重新请求目录）。 */
  allItems: [] as BloggerCardItem[],
  searchTimer: undefined as ReturnType<typeof setTimeout> | undefined,

  onShow() {
    if (consumeBloggersFollowFilterIntent()) this.setData({ followFilter: 'following' });
    void this.refreshFollowedBloggerIds();
    const loadedAt = this.lastLoadedAt;
    const sessionStale = !loadedAt || Date.now() - loadedAt > TAB_REFRESH_TTL_MS;
    if (!sessionStale) return;
    const cached = readSwrCache<BloggersCacheData>(BLOGGERS_CACHE_KEY);
    if (cached) {
      void this.applyBloggers(cached);
      if (isSwrCacheStale(BLOGGERS_CACHE_KEY)) void this.loadBloggers(false);
    } else {
      void this.loadBloggers(!loadedAt);
    }
  },

  /** 读取关注列表；未登录或云端不可用时视为未关注任何博主，不影响「全部」视图。 */
  async refreshFollowedBloggerIds() {
    let ids: string[] = [];
    try {
      ids = await getRepositories().follows.listFollowingBloggerIds();
    } catch {
      ids = [];
    }
    this.setData({ followedBloggerIds: ids });
    if (this.data.followFilter === 'following') this.applyFollowFilter();
    else if (this.data.status === 'empty' && this.allItems.length) this.applyFollowFilter();
  },

  handleFollowFilterChange(event: WechatMiniprogram.TouchEvent) {
    const filter = event.currentTarget.dataset.filter;
    if (filter !== 'all' && filter !== 'following') return;
    if (filter === this.data.followFilter) return;
    this.setData({ followFilter: filter });
    if (filter === 'following') void this.refreshFollowedBloggerIds();
    else this.applyFollowFilter();
  },

  /** 按关注筛选已渲染的卡片，避免为切换筛选重新请求目录。 */
  applyFollowFilter() {
    const following = new Set(this.data.followedBloggerIds);
    const items = this.data.followFilter === 'following'
      ? this.allItems.filter((item) => following.has(item.id))
      : this.allItems;
    this.setData({
      items,
      status: items.length ? 'ready' : 'empty',
      message: items.length ? '' : this.data.followFilter === 'following'
        ? '还没有关注的博主'
        : '没有找到符合条件的博主'
    });
  },

  onUnload() {
    this.requestVersion += 1;
    if (this.searchTimer) clearTimeout(this.searchTimer);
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

  async loadBloggers(showLoading = true) {
    const requestVersion = ++this.requestVersion;
    if (showLoading) this.setData({ status: 'loading', message: '' });
    try {
      // 列表页只展示博主基本信息，不再需要门店数据：
      // 常去城市已从列表移除（改由博主详情页展示），因此这里不请求门店。
      const bloggers = await getRepositories().catalog.listBloggers();
      if (requestVersion !== this.requestVersion) return;
      writeSwrCache(BLOGGERS_CACHE_KEY, { bloggers });
      void this.applyBloggers({ bloggers });
    } catch (error) {
      if (requestVersion !== this.requestVersion) return;
      const message = error instanceof RepositoryError ? error.message : '博主加载失败，请重试';
      this.setData({ status: 'error', message });
      this.lastLoadedAt = Date.now();
    }
  },

  async applyBloggers(cached: BloggersCacheData) {
    const { bloggers } = cached;
    const selected = deriveBloggerView(bloggers, { search: this.data.search });
    this.setData({
      status: selected.length ? 'ready' : 'empty',
      message: selected.length ? '' : '没有找到符合条件的博主',
      items: selected.map((blogger) => {
        const display = getBloggerDisplay(blogger);
        return {
          id: blogger.id,
          blogger,
          updateLabel: formatUpdatedAt(blogger.updatedAt),
          ...display
        };
      })
    });
    this.allItems = this.data.items;
    if (this.data.followFilter === 'following') this.applyFollowFilter();
    this.lastLoadedAt = Date.now();
  },

  handleSearch(event: WechatMiniprogram.Input) {
    this.setData({ search: event.detail.value });
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => void this.loadBloggers(), 250);
  },

  handleBloggerSelect(event: WechatMiniprogram.CustomEvent<{ bloggerId: string }>) {
    wx.navigateTo({
      url: `/pages/blogger-detail/index?id=${encodeURIComponent(event.detail.bloggerId)}`
    });
  },

  handleStateAction() {
    if (this.data.status === 'empty') {
      this.setData({ search: '' });
    }
    void this.loadBloggers();
  }
});

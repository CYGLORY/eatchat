import type { Store } from '../../models/store';
import type { StoreFeedbackDraft } from '../../models/feedback';
import type { VisitVideo } from '../../models/visit-video';
import { favoriteEvents } from '../../services/app-events';
import {
  readSwrCache,
  writeSwrCache,
  isSwrCacheStale,
  storeDetailCacheKey
} from '../../services/swr-cache';
import { getRepositories } from '../../services/repositories/factory';
import {
  buildOtherBloggerVisitCards,
  latestPublishedVideo,
  resolveVideoCover,
  type BloggerVisitSource,
  type StoreVisitBloggerCard
} from './store-detail-state';
import {
  buildSharePath,
  buildShareAppMessage,
  buildShareTimeline,
} from '../../utils/share';
import { mergeStoreTags } from '../../utils/format';

type Tab = 'shop';

interface ShopCard {
  store: Store;
  priceLabel: string;
  /** 百度 POI 分类在前、平台编辑标签在后的合并结果 */
  tagList: string[];
  favorite: boolean;
  publishedAt: number;
}

Page({
  data: {
    status: 'loading',
    message: '',
    store: null as Store | null,
    storeCoverPath: '',
    heroCoverBroken: false,
    heroBvid: '',
    heroTitle: '',
    activeTab: 'shop' as Tab,
    shopCards: [] as ShopCard[],
    otherBloggerCards: [] as StoreVisitBloggerCard[],
    otherBloggerPreview: [] as StoreVisitBloggerCard[],
    otherBloggerNamesLabel: '',
    otherBloggerOverflowCount: 0,
    bloggerAvatarBroken: [] as boolean[],
    sheetCoverBroken: [] as boolean[],
    showBloggerSheet: false,
    showFeedbackSheet: false,
    feedbackSubmitting: false,
    feedbackStoreId: '',
    feedbackStoreName: ''
  },
  storeId: '',
  bloggerId: '',
  requestVersion: 0,
  unsubscribeFavorites: undefined as (() => void) | undefined,

  onLoad(options: Record<string, string | undefined>) {
    this.storeId = options.id ? decodeURIComponent(options.id) : '';
    this.bloggerId = options.bloggerId ? decodeURIComponent(options.bloggerId) : '';
    if (!this.storeId) {
      this.setData({ status: 'error', message: '门店参数无效' });
      return;
    }
    this.unsubscribeFavorites = favoriteEvents.on(() => void this.loadStore(false));
    const cacheKey = storeDetailCacheKey(this.storeId);
    const cached = readSwrCache<import('../../services/repositories/contracts').StoreDetailFeed>(cacheKey);
    if (cached) {
      this.applyFeed(cached);
      if (isSwrCacheStale(cacheKey)) void this.loadStore(false);
    } else {
      void this.loadStore();
    }
  },

  onUnload() {
    this.requestVersion += 1;
    this.unsubscribeFavorites?.();
  },

  async loadStore(showLoading = true) {
    const requestVersion = ++this.requestVersion;
    if (showLoading) this.setData({ status: 'loading', message: '' });
    const repositories = getRepositories();
    try {
      const feed = await repositories.catalog.getStoreDetail(this.storeId);
      if (requestVersion !== this.requestVersion) return;
      writeSwrCache(storeDetailCacheKey(this.storeId), feed);
      this.applyFeed(feed);
    } catch {
      if (requestVersion === this.requestVersion) {
        this.setData({ status: 'error', message: '门店加载失败，请重试' });
      }
    }
  },

  applyFeed(feed: import('../../services/repositories/contracts').StoreDetailFeed) {
    const { store, bloggers, videos, favoriteStoreIds, stores } = feed;
    const currentVideos = this.bloggerId
      ? videos.filter((video) => video.bloggerId === this.bloggerId)
      : videos;
    const visitSources: BloggerVisitSource[] = bloggers.map((blogger) => ({
      blogger,
      videos: videos.filter((video) => video.bloggerId === blogger.id)
    }));
    const otherBloggerCards = buildOtherBloggerVisitCards(
      visitSources,
      this.bloggerId,
      store.imagePath
    );
    const heroVideo = latestPublishedVideo(currentVideos);
    this.setData({
      status: 'ready',
      store,
      storeCoverPath: resolveVideoCover(currentVideos),
      heroCoverBroken: false,
      heroBvid: heroVideo?.bvid ?? '',
      heroTitle: heroVideo?.title ?? '',
      activeTab: 'shop',
      shopCards: buildShopCards(currentVideos, this.storeId, store, stores ?? [store], favoriteStoreIds),
      otherBloggerCards,
      otherBloggerPreview: otherBloggerCards.slice(0, BLOGGER_PREVIEW_LIMIT),
      otherBloggerNamesLabel: otherBloggerCards.map((card) => card.name).join(' · '),
      otherBloggerOverflowCount: Math.max(0, otherBloggerCards.length - BLOGGER_PREVIEW_LIMIT),
      bloggerAvatarBroken: [],
      sheetCoverBroken: [],
      showBloggerSheet: false
    });
  },

  handleHeroCoverError() {
    this.setData({ heroCoverBroken: true });
  },

  handleShopLocate(event: WechatMiniprogram.TouchEvent) {
    const card = this.findShopCard(event.currentTarget.dataset.storeId);
    if (!card) return;
    wx.openLocation({
      latitude: card.store.latitude,
      longitude: card.store.longitude,
      name: card.store.name,
      address: card.store.address,
      scale: 16
    });
  },

  async handleShopWant(event: WechatMiniprogram.TouchEvent) {
    const card = this.findShopCard(event.currentTarget.dataset.storeId);
    if (!card) return;
    const next = !card.favorite;
    this.setData({
      shopCards: this.data.shopCards.map((item) =>
        item.store.id === card.store.id ? { ...item, favorite: next } : item
      )
    });
    try {
      await getRepositories().favorites.setFavorite(card.store.id, next);
    } catch {
      this.setData({
        shopCards: this.data.shopCards.map((item) =>
          item.store.id === card.store.id ? { ...item, favorite: !next } : item
        )
      });
      wx.showToast({ title: '收藏保存失败，请重试', icon: 'none' });
    }
  },

  findShopCard(storeId: unknown): ShopCard | undefined {
    if (typeof storeId !== 'string') return undefined;
    return this.data.shopCards.find((item) => item.store.id === storeId);
  },

  handleTabChange(event: WechatMiniprogram.TouchEvent) {
    const tab = event.currentTarget.dataset.tab;
    if (tab !== 'shop') return;
    this.setData({ activeTab: tab as Tab });
  },

  handleCopyHeroBvid() {
    const bvid = this.data.heroBvid;
    if (!bvid) return;
    wx.setClipboardData({
      data: bvid,
      success: () => wx.showToast({ title: 'BVID 已复制', icon: 'none' }),
      fail: () => wx.showToast({ title: '复制失败', icon: 'none' })
    });
  },

  /** 打开「都来过」底部上拉窗口；没有其他博主时不响应，避免出现空抽屉。 */
  handleOpenBloggerSheet() {
    if (this.data.otherBloggerCards.length === 0) return;
    this.setData({ showBloggerSheet: true, sheetCoverBroken: [] });
  },

  handleCloseBloggerSheet() {
    this.setData({ showBloggerSheet: false });
  },

  handleSheetTap() {
    // 阻止点击面板时冒泡到遮罩关闭
  },

  handleBloggerAvatarError(event: WechatMiniprogram.TouchEvent) {
    this.markBroken('bloggerAvatarBroken', event.currentTarget.dataset.index);
  },

  handleSheetCoverError(event: WechatMiniprogram.TouchEvent) {
    this.markBroken('sheetCoverBroken', event.currentTarget.dataset.index);
  },

  /** 把某个「都来过」头像/封面的加载失败标记进布尔数组，模板据此回退占位图。 */
  markBroken(field: 'bloggerAvatarBroken' | 'sheetCoverBroken', rawIndex: unknown) {
    const index = Number(rawIndex);
    const list = this.data[field];
    if (!Number.isInteger(index) || index < 0 || index >= list.length || list[index]) return;
    this.setData({ [field]: list.map((broken, i) => (i === index ? true : broken)) });
  },

  /** 进入该博主在同一门店的探店详情；无博主上下文时回退到无 bloggerId 的门店详情。 */
  handleBloggerCardTap(event: WechatMiniprogram.TouchEvent) {
    const bloggerId = event.currentTarget.dataset.bloggerId;
    if (typeof bloggerId !== 'string' || !bloggerId) return;
    this.setData({ showBloggerSheet: false });
    const path = `/pages/store-detail/index?id=${encodeURIComponent(this.storeId)}&bloggerId=${encodeURIComponent(bloggerId)}`;
    wx.navigateTo({ url: path });
  },

  handleShare() {
    // no-op: 分享由 open-type="share" 按钮触发
  },

  /** 记录当前点击分享按钮的门店信息，供 onShareAppMessage 使用 */
  onShareTap(event: WechatMiniprogram.TouchEvent) {
    const dataset = event.currentTarget.dataset;
    this._shareStoreId = dataset.storeId || this.storeId;
    this._shareStoreName = dataset.storeName || '';
    this._shareStoreCover = dataset.storeCover || '';
  },

  _shareStoreId: '',
  _shareStoreName: '',
  _shareStoreCover: '',

  handleFeedback(event: WechatMiniprogram.TouchEvent) {
    const { storeId, storeName } = event.currentTarget.dataset as { storeId?: string; storeName?: string };
    this.setData({
      showFeedbackSheet: true,
      feedbackSubmitting: false,
      feedbackStoreId: storeId || this.storeId,
      feedbackStoreName: storeName || this.data.store?.name || ''
    });
  },

  handleFeedbackClose() {
    this.setData({ showFeedbackSheet: false, feedbackSubmitting: false });
  },

  async handleFeedbackSubmit(
    event: WechatMiniprogram.CustomEvent<{ type: StoreFeedbackDraft['type']; description: string; imagePaths: string[] }>
  ) {
    const storeId = this.data.feedbackStoreId || this.storeId;
    if (!storeId) {
      wx.showToast({ title: '门店信息无效', icon: 'none' });
      return;
    }
    const { type, description, imagePaths } = event.detail;
    this.setData({ feedbackSubmitting: true });
    try {
      const uploaded = await this.uploadFeedbackImages(imagePaths);
      await getRepositories().feedback.submitFeedback({
        storeId,
        storeName: this.data.feedbackStoreName,
        type,
        description,
        imagePaths: uploaded
      });
      this.setData({ showFeedbackSheet: false, feedbackSubmitting: false });
      wx.showToast({ title: '已提交，感谢反馈', icon: 'success' });
    } catch {
      this.setData({ feedbackSubmitting: false });
      wx.showToast({ title: '提交失败，请重试', icon: 'none' });
    }
  },

  /** 图片在用户点击提交后才上传云端；本地/无云环境直接返回临时路径。 */
  async uploadFeedbackImages(paths: string[]): Promise<string[]> {
    if (paths.length === 0) return [];
    const cloudUpload = wx.cloud && typeof wx.cloud.uploadFile === 'function' ? wx.cloud.uploadFile : undefined;
    if (!cloudUpload) return paths;
    const uploaded: string[] = [];
    for (const filePath of paths) {
      const cloudPath = `eat-what/feedback/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
      const result = await cloudUpload({ cloudPath, filePath });
      uploaded.push(result.fileID);
    }
    return uploaded;
  },

  onShareAppMessage() {
    const storeId = this._shareStoreId || this.storeId;
    const storeName = this._shareStoreName || this.data.store?.name || '';
    const cover = this._shareStoreCover || this.data.storeCoverPath || '';
    const title = storeName ? `推荐 ${storeName}` : '发现身边好店';
    const path = buildSharePath('/pages/store-detail/index', { id: storeId });
    return buildShareAppMessage({
      title,
      path,
      imageUrl: cover || undefined,
    });
  },

  onShareTimeline() {
    const storeId = this._shareStoreId || this.storeId;
    const storeName = this._shareStoreName || this.data.store?.name || '';
    const cover = this._shareStoreCover || this.data.storeCoverPath || '';
    const title = storeName ? `推荐 ${storeName}` : '发现身边好店';
    return buildShareTimeline({
      title,
      query: { id: storeId },
      imageUrl: cover || undefined,
    });
  }
});

const BLOGGER_PREVIEW_LIMIT = 5;

/**
 * 构建"店铺" Tab 的卡片列表：
 * - 视频关联多门店 → 每家门店一张完整卡片（当前店置顶）
 * - 无视频 → 只有当前店一张卡
 */
function buildShopCards(
  videos: readonly VisitVideo[],
  currentStoreId: string,
  currentStore: Store,
  allStores: readonly Store[],
  favoriteStoreIds: readonly string[]
): ShopCard[] {
  const storesById = new Map(allStores.map((item) => [item.id, item]));
  const videoStoreIds = new Set<string>([currentStoreId]);
  for (const video of videos) {
    for (const storeId of video.storeIds) videoStoreIds.add(storeId);
  }
  const favoriteSet = new Set(favoriteStoreIds);

  let cards = [...videoStoreIds]
    .map((id) => storesById.get(id))
    .filter((item): item is Store => item !== undefined && item.status === 'published')
    .map((store) => {
      // 查找关联该门店的最早视频发布时间
      const relatedVideo = videos
        .filter((v) => v.storeIds.includes(store.id))
        .sort((a, b) => (a.publishedAt ?? a.updatedAt) - (b.publishedAt ?? b.updatedAt))[0];
      return {
        store,
        priceLabel: formatPrice(store.averagePriceCents),
        tagList: mergeStoreTags(store.poiTags, store.tags),
        favorite: favoriteSet.has(store.id),
        publishedAt: relatedVideo?.publishedAt ?? store.createdAt
      };
    });

  // 视频未关联当前店时补上当前店，且当前店始终置顶
  if (!cards.some((card) => card.store.id === currentStoreId)) {
    cards = [
      {
        store: currentStore,
        priceLabel: formatPrice(currentStore.averagePriceCents),
        tagList: mergeStoreTags(currentStore.poiTags, currentStore.tags),
        favorite: favoriteSet.has(currentStore.id),
        publishedAt: videos[0]?.publishedAt ?? currentStore.createdAt
      },
      ...cards
    ];
  }
  return [...cards].sort((a, b) =>
    a.store.id === currentStoreId ? -1 : b.store.id === currentStoreId ? 1 : 0
  );
}

function formatPrice(cents: number | null): string {
  if (cents === null || cents === undefined) return '';
  return `¥${(cents / 100).toFixed(0)}/人`;
}

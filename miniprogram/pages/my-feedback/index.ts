import type { StoreFeedback, StoreFeedbackStatus } from '../../models/feedback';
import { STORE_FEEDBACK_STATUS_LABELS, STORE_FEEDBACK_TYPE_LABELS } from '../../models/feedback';
import { RepositoryError } from '../../services/repositories/errors';
import { getRepositories } from '../../services/repositories/factory';
import { readSwrCache, writeSwrCache, isSwrCacheStale, MY_FEEDBACK_CACHE_KEY } from '../../services/swr-cache';
import { writeFeedbackViewedAt } from '../../services/feedback-read-state';

const CACHE_KEY = MY_FEEDBACK_CACHE_KEY;

interface FeedbackItemView {
  id: string;
  storeName: string;
  typeLabel: string;
  status: StoreFeedbackStatus;
  statusLabel: string;
  description: string;
  imagePaths: string[];
  createdAtLabel: string;
  handledAtLabel: string;
  handleNote: string;
}

function formatDateTime(ts?: number): string {
  if (!ts) return '';
  const d = new Date(ts);
  const pad = (value: number) => (value < 10 ? `0${value}` : `${value}`);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toView(item: StoreFeedback): FeedbackItemView {
  return {
    id: item.id,
    storeName: item.storeName || '门店',
    typeLabel: STORE_FEEDBACK_TYPE_LABELS[item.type] ?? '反馈',
    status: item.status,
    statusLabel: STORE_FEEDBACK_STATUS_LABELS[item.status] ?? '',
    description: item.description,
    imagePaths: item.imagePaths,
    createdAtLabel: formatDateTime(item.createdAt),
    handledAtLabel: formatDateTime(item.handledAt),
    handleNote: item.handleNote ?? ''
  };
}

Page({
  data: {
    status: 'loading' as 'loading' | 'ready' | 'error',
    message: '',
    items: [] as FeedbackItemView[]
  },
  requestVersion: 0,
  loadedAt: 0,

  onLoad() {
    void this.load(true);
  },

  onShow() {
    if (this.loadedAt && isSwrCacheStale(CACHE_KEY)) {
      void this.load(false);
    }
  },

  onUnload() {
    this.requestVersion += 1;
  },

  async onPullDownRefresh() {
    await this.load(false);
    wx.stopPullDownRefresh();
  },

  async load(showLoading: boolean) {
    const version = ++this.requestVersion;
    const cached = readSwrCache<StoreFeedback[]>(CACHE_KEY);
    if (cached) {
      this.applyItems(cached);
      this.markViewed();
    } else if (showLoading) {
      this.setData({ status: 'loading', message: '' });
    }

    if (cached && !isSwrCacheStale(CACHE_KEY)) return;

    try {
      const feedbacks = await getRepositories().feedback.listMyFeedback();
      if (version !== this.requestVersion) return;
      writeSwrCache(CACHE_KEY, feedbacks);
      this.applyItems(feedbacks);
      this.markViewed();
    } catch (error) {
      if (version !== this.requestVersion) return;
      if (cached) return;
      const message = error instanceof RepositoryError ? error.message : '加载失败，请重试';
      this.setData({ status: 'error', message });
    }
  },

  applyItems(feedbacks: StoreFeedback[]) {
    this.setData({ status: 'ready', message: '', items: feedbacks.map(toView) });
    this.loadedAt = Date.now();
  },

  markViewed() {
    writeFeedbackViewedAt(Date.now());
  },

  handleRetry() {
    void this.load(true);
  }
});

import type { StoreFeedback } from '../models/feedback';

/** 本地存储键：命名空间 + 版本号，结构变化时需迁移。 */
const FEEDBACK_READ_KEY = 'eat-what:feedback-read:v1';

interface FeedbackReadRecord {
  viewedAt: number;
}

/** 读取最近一次查看「我的反馈」的时间戳（毫秒）；无记录返回 0。 */
export function readFeedbackViewedAt(): number {
  try {
    const value = wx.getStorageSync(FEEDBACK_READ_KEY) as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return 0;
    const record = value as FeedbackReadRecord;
    return typeof record.viewedAt === 'number' && Number.isFinite(record.viewedAt) && record.viewedAt > 0
      ? record.viewedAt
      : 0;
  } catch {
    return 0;
  }
}

/** 记录已查看「我的反馈」的时间戳。 */
export function writeFeedbackViewedAt(viewedAt: number): void {
  try {
    wx.setStorageSync(FEEDBACK_READ_KEY, { viewedAt } as FeedbackReadRecord);
  } catch {
    // 存储不可用时静默失败
  }
}

/** 统计已处理但用户尚未查看的反馈数量（用于未读红点）。 */
export function countUnreadFeedback(feedbacks: readonly StoreFeedback[], viewedAt: number): number {
  return feedbacks.filter((item) => item.status !== 'pending' && (item.handledAt ?? 0) > viewedAt).length;
}

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoreFeedback } from '../../miniprogram/models/feedback';
import {
  countUnreadFeedback,
  readFeedbackViewedAt,
  writeFeedbackViewedAt
} from '../../miniprogram/services/feedback-read-state';

vi.stubGlobal('wx', {
  getStorageSync: vi.fn(),
  setStorageSync: vi.fn()
});

function feedback(overrides: Partial<StoreFeedback>): StoreFeedback {
  return {
    id: 'f1',
    storeId: 'store-1',
    storeName: '测试门店',
    type: 'address',
    description: '地址有误',
    imagePaths: [],
    status: 'pending',
    createdAt: 100,
    ...overrides
  };
}

beforeEach(() => {
  vi.mocked(wx.getStorageSync).mockReset();
  vi.mocked(wx.setStorageSync).mockReset();
});

describe('feedback read state', () => {
  it('does not count pending feedback as unread', () => {
    const items = [feedback({ status: 'pending', createdAt: 100 })];
    expect(countUnreadFeedback(items, 0)).toBe(0);
  });

  it('counts handled feedback newer than the last viewed time', () => {
    const items = [
      feedback({ id: 'a', status: 'resolved', handledAt: 200 }),
      feedback({ id: 'b', status: 'rejected', handledAt: 150 }),
      feedback({ id: 'c', status: 'resolved', handledAt: 50 })
    ];
    expect(countUnreadFeedback(items, 100)).toBe(2);
  });

  it('does not count handled feedback already viewed', () => {
    const items = [feedback({ status: 'resolved', handledAt: 80 })];
    expect(countUnreadFeedback(items, 100)).toBe(0);
  });

  it('reads and writes the viewed timestamp', () => {
    vi.mocked(wx.getStorageSync).mockReturnValue({ viewedAt: 1234 });
    expect(readFeedbackViewedAt()).toBe(1234);

    writeFeedbackViewedAt(5678);
    expect(wx.setStorageSync).toHaveBeenCalledWith('eat-what:feedback-read:v1', { viewedAt: 5678 });
  });

  it('returns 0 for missing or malformed read state', () => {
    vi.mocked(wx.getStorageSync).mockReturnValue(undefined);
    expect(readFeedbackViewedAt()).toBe(0);
    vi.mocked(wx.getStorageSync).mockReturnValue({ viewedAt: 'bad' });
    expect(readFeedbackViewedAt()).toBe(0);
  });
});

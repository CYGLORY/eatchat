import type { StoreFeedback, StoreFeedbackDraft } from '../../../models/feedback';
import type { FeedbackRepository } from '../contracts';

interface StoredLocalFeedback extends StoreFeedback {
  draft: StoreFeedbackDraft;
}

/**
 * 本地（develop）反馈仓库：内存保存，仅用于本地联调展示，
 * 不写入云数据库，重启开发者工具后清空。
 */
export class LocalFeedbackRepository implements FeedbackRepository {
  private readonly items: StoredLocalFeedback[] = [];

  async submitFeedback(draft: StoreFeedbackDraft): Promise<{ id: string; status: StoreFeedback['status'] }> {
    const now = Date.now();
    const id = `local-feedback-${now}-${this.items.length + 1}`;
    this.items.unshift({
      id,
      storeId: draft.storeId,
      storeName: draft.storeName,
      type: draft.type,
      description: draft.description,
      imagePaths: draft.imagePaths,
      status: 'pending',
      createdAt: now,
      draft
    });
    return { id, status: 'pending' };
  }

  async listMyFeedback(): Promise<StoreFeedback[]> {
    return this.items.map(({ draft: _draft, ...feedback }) => feedback);
  }

  async countMyFeedback(since: number): Promise<{ total: number; unread: number }> {
    return {
      total: this.items.length,
      unread: this.items.filter((item) => item.status !== 'pending' && (item.handledAt ?? 0) > since).length
    };
  }
}

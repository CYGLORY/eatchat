import type { StoreFeedback } from '../../../miniprogram/models/feedback';
import type { StoredStoreFeedbackDocument } from '../../shared/feedback-documents';

export interface StoreFeedbackDataSource {
  /** 门店必须存在且已发布，避免向未公开门店提交反馈。 */
  getPublishedStore(storeId: string): Promise<boolean>;
  submit(document: StoredStoreFeedbackDocument): Promise<void>;
  listByOwnerIdHash(ownerIdHash: string): Promise<StoreFeedback[]>;
  /** 轻量计数：总数与已处理且晚于 since 的数量（用于未读红点，避免拉全量列表）。 */
  countByOwnerIdHash(ownerIdHash: string, since: number): Promise<{ total: number; unread: number }>;
}

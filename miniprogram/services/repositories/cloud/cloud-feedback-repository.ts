import type { StoreFeedback, StoreFeedbackDraft } from '../../../models/feedback';
import type { CloudCaller } from '../../cloud/cloud-caller';
import type { FeedbackRepository } from '../contracts';

export class CloudFeedbackRepository implements FeedbackRepository {
  constructor(private readonly caller: CloudCaller) {}

  submitFeedback(draft: StoreFeedbackDraft): Promise<{ id: string; status: StoreFeedback['status'] }> {
    return this.caller.call<Record<string, unknown>, { id: string; status: StoreFeedback['status'] }>(
      'feedback',
      { action: 'submit', ...draft }
    );
  }

  listMyFeedback(): Promise<StoreFeedback[]> {
    return this.caller.call<Record<string, unknown>, StoreFeedback[]>('feedback', { action: 'listMine' });
  }

  countMyFeedback(since: number): Promise<{ total: number; unread: number }> {
    return this.caller.call<Record<string, unknown>, { total: number; unread: number }>(
      'feedback',
      { action: 'countMine', since }
    );
  }
}

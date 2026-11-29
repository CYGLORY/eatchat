export type FeedbackType = 'address' | 'hours' | 'closed' | 'mismatch' | 'other';
export type FeedbackStatus = 'pending' | 'resolved' | 'rejected';

export const FEEDBACK_TYPE_LABELS: Record<FeedbackType, string> = {
  address: '地址错误',
  hours: '营业时间有误',
  closed: '门店已停业',
  mismatch: '信息与实物不符',
  other: '其他问题'
};

export const FEEDBACK_STATUS_LABELS: Record<FeedbackStatus, string> = {
  pending: '待处理',
  resolved: '已处理',
  rejected: '已驳回'
};

export interface FeedbackItem {
  id: string;
  storeId: string;
  storeName: string;
  type: FeedbackType;
  description: string;
  imagePaths: string[];
  status: FeedbackStatus;
  createdAt: number;
  handledAt?: number;
  handleNote?: string;
}

export interface FeedbackQuery {
  page?: number;
  pageSize?: number;
  status?: FeedbackStatus;
  storeId?: string;
}

export interface FeedbackPage {
  items: FeedbackItem[];
  page: number;
  pageSize: number;
  hasMore: boolean;
}

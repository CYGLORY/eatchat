/** 门店反馈类型：地址错误 / 营业时间有误 / 已停业 / 信息不符 / 其他 */
export type StoreFeedbackType = 'address' | 'hours' | 'closed' | 'mismatch' | 'other';

/** 反馈处理状态 */
export type StoreFeedbackStatus = 'pending' | 'resolved' | 'rejected';

/** 门店反馈记录（提交后仅后台可见，审核前不公开） */
export interface StoreFeedback {
  id: string;
  storeId: string;
  /** 提交时门店名称快照，便于后台快速识别 */
  storeName: string;
  type: StoreFeedbackType;
  description: string;
  /** 云端图片文件ID（cloud://...），可为空 */
  imagePaths: string[];
  status: StoreFeedbackStatus;
  createdAt: number;
  handledAt?: number;
  handleNote?: string;
}

/** 客户端提交的反馈内容（服务端补充身份、状态与时间） */
export interface StoreFeedbackDraft {
  storeId: string;
  storeName: string;
  type: StoreFeedbackType;
  description: string;
  imagePaths: string[];
}

export const STORE_FEEDBACK_TYPE_LABELS: Record<StoreFeedbackType, string> = {
  address: '地址错误',
  hours: '营业时间有误',
  closed: '门店已停业',
  mismatch: '信息与实物不符',
  other: '其他问题'
};

export const STORE_FEEDBACK_STATUS_LABELS: Record<StoreFeedbackStatus, string> = {
  pending: '待处理',
  resolved: '已处理',
  rejected: '已驳回'
};

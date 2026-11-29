import { Badge } from 'antd';
import type { CatalogStatus } from '../models/catalog';

/**
 * 状态 Badge：色 + 文字双传达（design-tokens status 映射）
 * 待审核 → warning；已发布 → success；已下线 → 灰色；已拒绝 → danger（预留）
 */
const STATUS_CONFIG: Record<string, { color: string; text: string }> = {
  draft: { color: 'warning', text: '待审核' },
  published: { color: 'success', text: '已发布' },
  offline: { color: 'default', text: '已下线' },
  rejected: { color: 'error', text: '已拒绝' }
};

export default function StatusBadge({ status }: { status: CatalogStatus }) {
  const config = STATUS_CONFIG[status] ?? { color: 'default', text: status };
  return <Badge status={config.color as 'warning' | 'success' | 'default' | 'error'} text={config.text} />;
}

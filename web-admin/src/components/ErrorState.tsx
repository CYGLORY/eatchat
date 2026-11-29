import { Alert, Button, Space } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';

interface ErrorStateProps {
  message?: string;
  onRetry?: () => void;
}

/** 页面级错误态：Alert + 重试按钮 */
export default function ErrorState({ message = '页面加载失败', onRetry }: ErrorStateProps) {
  return (
    <Alert
      type="error"
      showIcon
      message={message}
      action={
        onRetry ? (
          <Button size="small" icon={<ReloadOutlined />} onClick={onRetry}>
            重试
          </Button>
        ) : undefined
      }
    />
  );
}

/** 空态统一引导 */
export function EmptyHint({ text, actions }: { text: string; actions?: React.ReactNode }) {
  return (
    <div style={{ textAlign: 'center', padding: '48px 16px', color: 'var(--color-muted)' }}>
      <div style={{ fontSize: 14, marginBottom: 12 }}>{text}</div>
      {actions ? <Space>{actions}</Space> : null}
    </div>
  );
}

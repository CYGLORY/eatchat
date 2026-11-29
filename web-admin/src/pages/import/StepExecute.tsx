import { Alert, Button, Progress, Space, Statistic } from 'antd';
import { PauseCircleOutlined, PlayCircleOutlined } from '@ant-design/icons';

interface StepExecuteProps {
  running: boolean;
  done: number;
  total: number;
  onStart: () => void;
  onCancel: () => void;
}

/** Step 5 执行导入：确认 + 进度条 + 取消（page-prompts §8 Step5） */
export default function StepExecute({ running, done, total, onStart, onCancel }: StepExecuteProps) {
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);

  return (
    <div>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 24 }}
        message="导入将逐行写入正式数据并记录审计日志"
        description={`共 ${total} 行将执行，校验失败的行将被跳过。执行使用有界并发，可随时取消，已写入的数据会保留。`}
      />

      {!running ? (
        <div style={{ textAlign: 'center', padding: 32 }}>
          <Button
            type="primary"
            size="large"
            icon={<PlayCircleOutlined />}
            onClick={onStart}
            disabled={total === 0}
          >
            确认并开始导入
          </Button>
        </div>
      ) : (
        <div style={{ padding: 24 }}>
          <Progress percent={percent} status={running ? 'active' : 'normal'} />
          <Space style={{ marginTop: 16, width: '100%', justifyContent: 'space-between' }}>
            <Statistic
              title="已处理"
              value={done}
              suffix={`/ 共 ${total} 行`}
              valueStyle={{ fontSize: 18 }}
            />
            <Button icon={<PauseCircleOutlined />} onClick={onCancel}>
              取消导入
            </Button>
          </Space>
        </div>
      )}
    </div>
  );
}

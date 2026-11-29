import { Button, Space, Statistic, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DownloadOutlined, CheckCircleFilled } from '@ant-design/icons';
import type { ExecuteRowResult } from '../../services/import';

interface StepResultProps {
  results: ExecuteRowResult[];
  onDownloadFailedCsv: () => void;
  onFinish: () => void;
}

const STATUS_TAG: Record<string, { color: string; label: string }> = {
  created: { color: 'success', label: '新增成功' },
  updated: { color: 'processing', label: '更新成功' },
  skipped: { color: 'default', label: '跳过' },
  failed: { color: 'error', label: '失败' }
};

/** Step 6 结果报告：统计 + 失败明细 + 下载失败行 CSV（page-prompts §8 Step6） */
export default function StepResult({ results, onDownloadFailedCsv, onFinish }: StepResultProps) {
  const count = (s: string) => results.filter((r) => r.status === s).length;
  const failed = results.filter((r) => r.status === 'failed');

  const columns: ColumnsType<ExecuteRowResult> = [
    {
      title: '行号',
      dataIndex: 'rowIndex',
      width: 90,
      render: (i: number) => <span className="num">{i + 2}</span>
    },
    {
      title: '结果',
      dataIndex: 'status',
      width: 120,
      render: (s: string) => {
        const cfg = STATUS_TAG[s] ?? { color: 'default', label: s };
        return <Tag color={cfg.color}>{cfg.label}</Tag>;
      }
    },
    {
      title: '详情',
      dataIndex: 'message',
      render: (m?: string) => <span style={{ fontSize: 13 }}>{m ?? ''}</span>
    }
  ];

  return (
    <div>
      <div style={{ display: 'flex', gap: 32, marginBottom: 24, alignItems: 'center' }}>
        <CheckCircleFilled style={{ fontSize: 40, color: 'var(--color-success)' }} />
        <Statistic title="新增成功" value={count('created')} valueStyle={{ color: 'var(--color-success)' }} />
        <Statistic title="更新成功" value={count('updated')} valueStyle={{ color: 'var(--color-info)' }} />
        <Statistic title="跳过" value={count('skipped')} valueStyle={{ color: 'var(--color-muted)' }} />
        <Statistic title="失败" value={count('failed')} valueStyle={{ color: 'var(--color-danger)' }} />
      </div>

      {failed.length > 0 ? (
        <Table<ExecuteRowResult>
          columns={columns}
          dataSource={results}
          rowKey="rowIndex"
          size="small"
          pagination={{ pageSize: 10, showSizeChanger: false }}
          style={{ marginBottom: 16 }}
        />
      ) : null}

      <div style={{ textAlign: 'right' }}>
        <Space>
          {failed.length > 0 ? (
            <Button icon={<DownloadOutlined />} onClick={onDownloadFailedCsv}>
              下载失败行 CSV（含修正列）
            </Button>
          ) : null}
          <Button type="primary" onClick={onFinish}>
            完成
          </Button>
        </Space>
      </div>
    </div>
  );
}

import { Alert, Button, Space, Spin, Statistic, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { RowPlan } from '../../services/import';

interface StepResolveProps {
  loading: boolean;
  loadingText?: string;
  rows: Array<{ rowIndex: number; name?: string }>;
  plans: RowPlan[];
  onDownloadFailedCsv: () => void;
}

const ACTION_TAG: Record<string, { color: string; label: string }> = {
  new: { color: 'success', label: '新增' },
  update: { color: 'processing', label: '更新' },
  skip: { color: 'default', label: '跳过' },
  fail: { color: 'error', label: '失败' }
};

/** Step 4 校验修正：预检结果 + 行级动作判定（page-prompts §8 Step4） */
export default function StepResolve({ loading, loadingText, rows, plans, onDownloadFailedCsv }: StepResolveProps) {
  const count = (action: string) => plans.filter((p) => p.action === action).length;
  const hasFail = count('fail') > 0;

  const columns: ColumnsType<RowPlan> = [
    {
      title: '行号',
      dataIndex: 'rowIndex',
      width: 90,
      render: (i: number) => <span className="num">{i + 2}</span>
    },
    {
      title: '内容',
      dataIndex: 'name',
      width: 220,
      render: (_, row) => {
        const raw = rows.find((r) => r.rowIndex === row.rowIndex);
        return <span style={{ fontSize: 13 }}>{raw?.name ?? '-'}</span>;
      }
    },
    {
      title: '预判动作',
      dataIndex: 'action',
      width: 110,
      render: (a: string) => {
        const cfg = ACTION_TAG[a] ?? { color: 'default', label: a };
        return <Tag color={cfg.color}>{cfg.label}</Tag>;
      }
    },
    {
      title: '说明',
      dataIndex: 'message',
      render: (m?: string) => <span style={{ fontSize: 13, color: 'var(--color-fg-secondary)' }}>{m ?? ''}</span>
    }
  ];

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: 48 }}>
        <Spin size="large" />
        <div style={{ marginTop: 16, color: 'var(--color-muted)' }}>{loadingText ?? `正在校验 ${rows.length} 行…`}</div>
      </div>
    );
  }

  return (
    <div>
      {hasFail ? (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 16 }}
          message="存在校验失败的行，执行时将跳过这些行"
          description={
            <Space>
              <span>可下载失败行 CSV 修正后重新导入。</span>
              <Button size="small" onClick={onDownloadFailedCsv}>下载失败行 CSV</Button>
            </Space>
          }
        />
      ) : (
        <Alert type="success" showIcon style={{ marginBottom: 16 }} message="全部行校验通过" />
      )}

      <div style={{ display: 'flex', gap: 32, marginBottom: 16 }}>
        <Statistic title="将新增" value={count('new')} valueStyle={{ color: 'var(--color-success)' }} />
        <Statistic title="将更新" value={count('update')} valueStyle={{ color: 'var(--color-info)' }} />
        <Statistic title="将跳过" value={count('skip')} valueStyle={{ color: 'var(--color-muted)' }} />
        <Statistic title="将失败" value={count('fail')} valueStyle={{ color: 'var(--color-danger)' }} />
      </div>

      <Typography.Paragraph type="secondary" style={{ fontSize: 13 }}>
        博主按 B站UID 去重：已存在自动跳过（不更新）；门店按 名称+城市 去重：已存在直接跳过。博主昵称/头像/粉丝数/主页均由 B站 实时拉取。
      </Typography.Paragraph>

      <Table<RowPlan>
        columns={columns}
        dataSource={plans}
        rowKey="rowIndex"
        pagination={{ pageSize: 20, showSizeChanger: false }}
        size="small"
      />
    </div>
  );
}

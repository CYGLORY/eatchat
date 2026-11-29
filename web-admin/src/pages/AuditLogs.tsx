import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Avatar,
  Card,
  DatePicker,
  Descriptions,
  Input,
  Select,
  Space,
  Table,
  Tag
} from 'antd';
import type { TableProps } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import PageHeader from '../components/PageHeader';
import ErrorState from '../components/ErrorState';
import { listAuditLogs } from '../services/api';
import type { AuditItem } from '../models/audit';
import { AUDIT_ACTION_LABEL, AUDIT_TARGET_LABEL } from '../models/audit';
import type { TargetType } from '../models/catalog';

const PAGE_SIZE = 20;

const ACTION_COLOR: Record<string, string> = {
  saveStore: 'blue',
  saveBlogger: 'blue',
  saveVisitVideo: 'blue',
  setStoreStatus: 'orange',
  setBloggerStatus: 'orange',
  setVisitVideoStatus: 'orange',
  createAdmin: 'red'
};

function ActionTag({ action }: { action: string }) {
  const label = AUDIT_ACTION_LABEL[action] ?? action;
  return <Tag color={ACTION_COLOR[action] ?? 'default'}>{label}</Tag>;
}

function diffSummary(before?: Record<string, unknown> | null, after?: Record<string, unknown> | null): string | null {
  if (!before || !after) return null;
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changes: string[] = [];
  keys.forEach((k) => {
    const b = before[k];
    const a = after[k];
    if (JSON.stringify(b) !== JSON.stringify(a)) {
      changes.push(`${k}: ${b ?? '空'} → ${a ?? '空'}`);
    }
  });
  return changes.length > 0 ? changes.join('；') : null;
}

/** 审计日志：筛选 + 表格 + 展开行 before/after 对照（page-prompts §9） */
export default function AuditLogs() {
  const [items, setItems] = useState<AuditItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [targetType, setTargetType] = useState<TargetType | undefined>(undefined);
  const [action, setAction] = useState<string | undefined>(undefined);
  const [keyword, setKeyword] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listAuditLogs({
        page,
        pageSize: PAGE_SIZE,
        ...(targetType ? { targetType } : {})
      });
      setItems(data.items);
      setHasMore(data.hasMore);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [page, targetType]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    let result = items;
    if (action) result = result.filter((i) => i.action === action);
    if (keyword.trim()) {
      const k = keyword.trim().toLowerCase();
      result = result.filter(
        (i) => i.targetId.toLowerCase().includes(k) || (i.actorName ?? '').toLowerCase().includes(k)
      );
    }
    return result;
  }, [items, action, keyword]);

  const columns: TableProps<AuditItem>['columns'] = [
    {
      title: '时间',
      dataIndex: 'createdAt',
      width: 180,
      render: (t: number) => (
        <span className="num" style={{ fontSize: 13 }}>{dayjs(t).format('YYYY-MM-DD HH:mm:ss')}</span>
      )
    },
    {
      title: '操作人',
      dataIndex: 'actorName',
      width: 160,
      render: (name: string | undefined, row) => {
        const label = name ?? row.actorAdminId ?? '未知';
        return (
          <Space size={6}>
            <Avatar size={22} style={{ background: 'var(--color-primary-bg)', color: 'var(--color-primary)', fontSize: 12 }}>
              {(label || '?').slice(0, 1)}
            </Avatar>
            <span style={{ fontSize: 13 }}>{name ?? (row.actorAdminId ? row.actorAdminId.slice(0, 8) : '未知')}</span>
          </Space>
        );
      }
    },
    {
      title: '操作类型',
      dataIndex: 'action',
      width: 130,
      render: (a: string) => <ActionTag action={a} />
    },
    {
      title: '对象',
      dataIndex: 'targetType',
      width: 180,
      render: (t: TargetType, row) => (
        <Space size={6}>
          <Tag>{AUDIT_TARGET_LABEL[t] ?? t}</Tag>
          <span style={{ fontSize: 13, color: 'var(--color-fg-secondary)' }}>{row.targetId}</span>
        </Space>
      )
    },
    {
      title: '操作详情',
      dataIndex: 'action',
      render: (a: string, row) => {
        const summary = diffSummary(row.before, row.after);
        return (
          <span style={{ fontSize: 13, color: 'var(--color-fg-secondary)' }}>
            {summary ?? `${AUDIT_ACTION_LABEL[a] ?? a}（展开查看详情）`}
          </span>
        );
      }
    }
  ];

  if (error) {
    return (
      <div className="admin-page">
        <PageHeader title="审计日志" />
        <ErrorState message={error} onRetry={() => void load()} />
      </div>
    );
  }

  return (
    <div className="admin-page">
      <PageHeader
        title="审计日志"
        subtitle="记录所有写操作留痕。注：操作类型等筛选在服务端支持前仅过滤当前页"
      />

      <Card style={{ marginBottom: 16 }} styles={{ body: { padding: 16 } }}>
        <Space wrap size={12}>
          <Select
            placeholder="操作类型"
            allowClear
            style={{ width: 160 }}
            value={action}
            onChange={setAction}
            options={Object.entries(AUDIT_ACTION_LABEL).map(([value, label]) => ({ value, label }))}
          />
          <Select
            placeholder="对象类型"
            allowClear
            style={{ width: 140 }}
            value={targetType}
            onChange={(v) => {
              setTargetType(v);
              setPage(1);
            }}
            options={[
              { value: 'blogger', label: '博主' },
              { value: 'store', label: '门店' },
              { value: 'visit_video', label: '视频' },
              { value: 'admin', label: '管理员' }
            ]}
          />
          <DatePicker.RangePicker
            placeholder={['开始时间', '结束时间']}
            allowClear
            style={{ width: 280 }}
            disabled
          />
          <Input.Search
            placeholder="搜索对象 ID"
            allowClear
            prefix={<SearchOutlined />}
            style={{ width: 220 }}
            onSearch={setKeyword}
          />
        </Space>
      </Card>

      <Card>
        <Table<AuditItem>
          rowKey="id"
          columns={columns}
          dataSource={visible}
          loading={loading}
          expandable={{
            expandedRowRender: (row) => (
              <Descriptions
                column={1}
                size="small"
                bordered
                items={[
                  { key: 'before', label: '修改前', children: row.before ? <pre style={{ margin: 0, fontSize: 12 }}>{JSON.stringify(row.before, null, 2)}</pre> : <span style={{ color: 'var(--color-meta)' }}>未提供（需后端补充 before 字段）</span> },
                  { key: 'after', label: '修改后', children: row.after ? <pre style={{ margin: 0, fontSize: 12 }}>{JSON.stringify(row.after, null, 2)}</pre> : <span style={{ color: 'var(--color-meta)' }}>未提供（需后端补充 after 字段）</span> }
                ]}
              />
            )
          }}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total: hasMore ? page * PAGE_SIZE + 1 : visible.length,
            showSizeChanger: false,
            onChange: setPage
          }}
          locale={{ emptyText: '暂无审计记录' }}
        />
      </Card>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, Card, Col, Empty, message, notification, Popconfirm, Row, Skeleton, Space, Tag, Typography } from 'antd';
import { CheckCircleFilled, ShopOutlined, TeamOutlined, FileSearchOutlined } from '@ant-design/icons';
import PageHeader from '../components/PageHeader';
import ErrorState from '../components/ErrorState';
import StatusBadge from '../components/StatusBadge';
import { getDashboard, listBloggers, listStores, setBloggerStatus, setStoreStatus } from '../services/api';
import type { AdminDashboard } from '../models/api';
import type { CatalogStatus } from '../models/catalog';

interface PendingItem {
  key: string;
  kind: 'blogger' | 'store';
  id: string;
  name: string;
  status: CatalogStatus;
  updatedAt: number;
}

function KpiCard(props: {
  icon: React.ReactNode;
  label: string;
  value: number;
  accent?: boolean;
  onClick?: () => void;
}) {
  return (
    <Card
      hoverable={!!props.onClick}
      onClick={props.onClick}
      style={{ cursor: props.onClick ? 'pointer' : 'default' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span
          style={{
            width: 40,
            height: 40,
            borderRadius: 'var(--radius-md)',
            background: props.accent ? 'var(--color-primary-bg)' : 'var(--color-surface-hover)',
            color: props.accent ? 'var(--color-primary)' : 'var(--color-muted)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 20
          }}
        >
          {props.icon}
        </span>
        <div>
          <div style={{ fontSize: 13, color: 'var(--color-muted)' }}>{props.label}</div>
          <div className="kpi-number">{props.value.toLocaleString()}</div>
        </div>
      </div>
    </Card>
  );
}

/** 概览：4 KPI 卡 + 待审列表（page-prompts §3） */
export default function Dashboard() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dashboard, setDashboard] = useState<AdminDashboard | null>(null);
  const [pending, setPending] = useState<PendingItem[]>([]);
  const [pendingLoading, setPendingLoading] = useState(true);
  const [approving, setApproving] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getDashboard();
      setDashboard(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (!dashboard) return;
    let alive = true;
    setPendingLoading(true);
    const loadPending = async () => {
      try {
        const [bloggers, stores] = await Promise.all([
          listBloggers({ page: 1, pageSize: 10, status: 'draft' }),
          listStores({ page: 1, pageSize: 10, status: 'draft' })
        ]);
        if (!alive) return;
        const merged: PendingItem[] = [
          ...bloggers.items.map((i) => ({
            key: `blogger-${i.id}`,
            kind: 'blogger' as const,
            id: i.id,
            name: i.name,
            status: i.status,
            updatedAt: i.updatedAt
          })),
          ...stores.items.map((i) => ({
            key: `store-${i.id}`,
            kind: 'store' as const,
            id: i.id,
            name: i.name,
            status: i.status,
            updatedAt: i.updatedAt
          }))
        ].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 10);
        setPending(merged);
      } catch {
        // 待审列表加载失败不阻塞 KPI 展示
        setPending([]);
      } finally {
        if (alive) setPendingLoading(false);
      }
    };
    void loadPending();
    return () => {
      alive = false;
    };
  }, [dashboard]);

  const kpis = useMemo(() => {
    if (!dashboard) return [];
    const bloggerTotal =
      dashboard.bloggerCounts.draft + dashboard.bloggerCounts.published + dashboard.bloggerCounts.offline;
    const storeTotal =
      dashboard.storeCounts.draft + dashboard.storeCounts.published + dashboard.storeCounts.offline;
    const pendingTotal = dashboard.bloggerCounts.draft + dashboard.storeCounts.draft;
    const publishedTotal = dashboard.bloggerCounts.published + dashboard.storeCounts.published;
    return [
      { key: 'bloggers', icon: <TeamOutlined />, label: '博主总数', value: bloggerTotal, onClick: () => navigate('/bloggers') },
      { key: 'stores', icon: <ShopOutlined />, label: '门店总数', value: storeTotal, onClick: () => navigate('/stores') },
      { key: 'pending', icon: <FileSearchOutlined />, label: '待审核内容', value: pendingTotal, accent: true, onClick: () => navigate('/bloggers') },
      { key: 'published', icon: <CheckCircleFilled />, label: '已发布内容', value: publishedTotal, onClick: () => navigate('/stores') }
    ];
  }, [dashboard, navigate]);

  const handleApproveAll = async () => {
    setApproving(true);
    let approved = 0;
    const failures: string[] = [];
    try {
      const collectAll = async (
        kind: 'blogger' | 'store',
        fetchPage: (page: number) => Promise<{
          items: Array<{ id: string; name: string; revision: number }>;
          hasMore: boolean;
        }>
      ): Promise<Array<{ id: string; name: string; kind: 'blogger' | 'store'; revision: number }>> => {
        const all: Array<{ id: string; name: string; kind: 'blogger' | 'store'; revision: number }> = [];
        let page = 1;
        for (;;) {
          const res = await fetchPage(page);
          all.push(...res.items.map((i) => ({ id: i.id, name: i.name, revision: i.revision, kind })));
          if (!res.hasMore || page >= 50) break;
          page += 1;
        }
        return all;
      };
      const pendingItems = [
        ...(await collectAll('blogger', (page) => listBloggers({ page, pageSize: 100, status: 'draft' }))),
        ...(await collectAll('store', (page) => listStores({ page, pageSize: 100, status: 'draft' })))
      ];
      for (const item of pendingItems) {
        const label = `${item.kind === 'blogger' ? '博主' : '门店'}「${item.name}」`;
        try {
          if (item.kind === 'blogger') {
            await setBloggerStatus(item.id, 'published', item.revision);
          } else {
            await setStoreStatus(item.id, 'published', item.revision);
          }
          approved += 1;
        } catch (err) {
          failures.push(`${label}：${err instanceof Error ? err.message : '未知错误'}`);
        }
      }
      if (failures.length > 0) {
        notification.warning({
          message: `已发布 ${approved} 条，${failures.length} 条失败`,
          description: failures.slice(0, 5).join('；'),
          duration: 10
        });
      } else {
        message.success(`已发布全部 ${approved} 条待审核内容`);
      }
    } catch (err) {
      notification.error({
        message: '一键发布失败',
        description: err instanceof Error ? err.message : '未知错误',
        duration: 10
      });
    } finally {
      setApproving(false);
      void load();
    }
  };

  if (error) {
    return (
      <div className="admin-page">
        <PageHeader title="概览" />
        <ErrorState message={error} onRetry={() => void load()} />
      </div>
    );
  }

  return (
    <div className="admin-page">
      <PageHeader title="概览" subtitle="目录运营数据总览" />
      <Row gutter={16} style={{ marginBottom: 24 }}>
        {kpis.map((kpi) => (
          <Col span={6} key={kpi.key}>
            {loading ? (
              <Card><Skeleton active paragraph={{ rows: 1 }} /></Card>
            ) : (
              <KpiCard {...kpi} />
            )}
          </Col>
        ))}
      </Row>
      <Card
        title={
          <Space>
            <FileSearchOutlined />
            <span>待审核内容</span>
            <Tag color="warning">{pending.length}</Tag>
          </Space>
        }
        extra={
          pending.length > 0 ? (
            <Popconfirm
              title="一键发布全部待审核内容？"
              description="将把所有草稿状态的博主与门店设为已发布"
              okText="发布"
              cancelText="取消"
              onConfirm={() => void handleApproveAll()}
            >
              <Button type="primary" size="small" icon={<CheckCircleFilled />} loading={approving}>
                一键审核发布
              </Button>
            </Popconfirm>
          ) : null
        }
      >
        {pendingLoading ? (
          <Skeleton active paragraph={{ rows: 4 }} />
        ) : pending.length === 0 ? (
          <Empty
            image={null}
            description={
              <Space direction="vertical" size={4}>
                <CheckCircleFilled style={{ color: 'var(--color-success)', fontSize: 28 }} />
                <span style={{ color: 'var(--color-fg-secondary)' }}>暂无待审核内容，一切正常</span>
              </Space>
            }
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {pending.map((item) => (
              <div
                key={item.key}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 0',
                  borderBottom: '1px solid var(--color-border-soft)'
                }}
              >
                <Space size={8}>
                  <Tag color={item.kind === 'blogger' ? 'geekblue' : 'purple'}>
                    {item.kind === 'blogger' ? '博主' : '门店'}
                  </Tag>
                  <Typography.Text ellipsis style={{ maxWidth: 260 }}>
                    {item.name}
                  </Typography.Text>
                  <StatusBadge status={item.status} />
                </Space>
                <Space size={12}>
                  <span style={{ fontSize: 13, color: 'var(--color-meta)' }}>
                    {new Date(item.updatedAt).toLocaleString('zh-CN')}
                  </span>
                  <Button
                    size="small"
                    type="link"
                    onClick={() => navigate(`/${item.kind}s/${item.id}`)}
                  >
                    去审核
                  </Button>
                </Space>
              </div>
            ))}
            <div style={{ paddingTop: 12, textAlign: 'right' }}>
              <Link to="/import">去批量导入</Link>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

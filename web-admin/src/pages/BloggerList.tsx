import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Input, message, Popconfirm, Select, Space, Table } from 'antd';
import {
  CheckCircleOutlined,
  DeleteOutlined,
  PlusOutlined,
  PauseCircleOutlined,
  SearchOutlined,
  UploadOutlined
} from '@ant-design/icons';
import PageHeader from '../components/PageHeader';
import ErrorState from '../components/ErrorState';
import { deleteBlogger, getBlogger, listBloggers, setBloggerStatus } from '../services/api';
import type { CatalogStatus } from '../models/catalog';
import { buildBloggerColumns } from './bloggerColumns';
import type { BloggerRow } from './bloggerColumns';

const PAGE_SIZE = 20;

/** 博主列表：筛选 + 表格 + 状态 Badge + 批量发布/下线（page-prompts §4） */
export default function BloggerList() {
  const navigate = useNavigate();
  const [rows, setRows] = useState<BloggerRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [status, setStatus] = useState<CatalogStatus | undefined>(undefined);
  const [keyword, setKeyword] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<React.Key[]>([]);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listBloggers({ page, pageSize: PAGE_SIZE, status });
      // 列表接口仅返回摘要，当前页并行拉取详情补齐粉丝数/区域
      const enriched = await Promise.all(
        data.items.map(async (item) => {
          try {
            const detail = await getBlogger(item.id);
            return { ...item, followerCount: detail.followerCount, regions: detail.regions };
          } catch {
            return { ...item };
          }
        })
      );
      setRows(enriched);
      setHasMore(data.hasMore);
      setSelectedKeys([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [page, status]);

  useEffect(() => {
    void load();
  }, [load]);

  const visibleRows = useMemo(() => {
    let result = rows;
    if (keyword.trim()) {
      const k = keyword.trim().toLowerCase();
      result = result.filter((r) => r.name.toLowerCase().includes(k));
    }
    return result;
  }, [rows, keyword]);

  const applyStatus = async (ids: string[], next: 'published' | 'offline', label: string) => {
    for (const id of ids) {
      try {
        const current = rows.find((r) => r.id === id);
        await setBloggerStatus(id, next, current?.revision ?? 0);
      } catch (err) {
        message.error(`${label}失败：${err instanceof Error ? err.message : '未知错误'}`);
        return;
      }
    }
    message.success(`已${label} ${ids.length} 条`);
    void load();
  };

  const applyDelete = async (ids: string[]) => {
    setDeleting(true);
    const failed: string[] = [];
    for (const id of ids) {
      try {
        const current = rows.find((r) => r.id === id);
        await deleteBlogger(id, current?.revision ?? 0);
      } catch {
        failed.push(id);
      }
    }
    setDeleting(false);
    if (failed.length === 0) {
      message.success(`已删除 ${ids.length} 个博主`);
    } else {
      message.error(`删除完成，其中 ${failed.length} 个失败（可能有关联探店视频或已被删除）`);
    }
    void load();
  };

  if (error) {
    return (
      <div className="admin-page">
        <PageHeader title="博主管理" />
        <ErrorState message={error} onRetry={() => void load()} />
      </div>
    );
  }

  return (
    <div className="admin-page">
      <PageHeader
        title="博主管理"
        subtitle="管理平台博主"
        extra={
          <Space>
            <Button icon={<UploadOutlined />} onClick={() => navigate('/import')}>
              批量导入
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/bloggers/new')}>
              新建博主
            </Button>
          </Space>
        }
      />

      <Card style={{ marginBottom: 16 }} styles={{ body: { padding: 16 } }}>
        <Space wrap size={12}>
          <Select
            placeholder="状态"
            allowClear
            style={{ width: 140 }}
            value={status}
            onChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
            options={[
              { value: 'draft', label: '待审核' },
              { value: 'published', label: '已发布' },
              { value: 'offline', label: '已下线' }
            ]}
          />
          <Input.Search
            placeholder="搜索昵称 / 平台账号"
            allowClear
            prefix={<SearchOutlined />}
            style={{ width: 260 }}
            onSearch={setKeyword}
          />
        </Space>
      </Card>

      {selectedKeys.length > 0 ? (
        <Card size="small" style={{ marginBottom: 16 }}>
          <Space>
            <span style={{ fontSize: 13, color: 'var(--color-fg-secondary)' }}>
              已选 {selectedKeys.length} 项
            </span>
            <Popconfirm title="批量发布所选博主？" onConfirm={() => void applyStatus(selectedKeys as string[], 'published', '发布')}>
              <Button size="small" icon={<CheckCircleOutlined />}>批量发布</Button>
            </Popconfirm>
            <Popconfirm title="批量下线所选博主？" onConfirm={() => void applyStatus(selectedKeys as string[], 'offline', '下线')}>
              <Button size="small" icon={<PauseCircleOutlined />}>批量下线</Button>
            </Popconfirm>
            <Popconfirm
              title={`确定删除选中的 ${selectedKeys.length} 个博主？删除后不可恢复。`}
              onConfirm={() => void applyDelete(selectedKeys as string[])}
            >
              <Button size="small" danger icon={<DeleteOutlined />} loading={deleting}>
                批量删除
              </Button>
            </Popconfirm>
            <Button size="small" type="text" onClick={() => setSelectedKeys([])}>清空</Button>
          </Space>
        </Card>
      ) : null}

      <Card>
        <Table<BloggerRow>
          rowKey="id"
          columns={buildBloggerColumns({ navigate, onApplyStatus: applyStatus })}
          dataSource={visibleRows}
          loading={loading}
          rowSelection={{ selectedRowKeys: selectedKeys, onChange: setSelectedKeys }}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total: hasMore ? page * PAGE_SIZE + 1 : visibleRows.length,
            showSizeChanger: false,
            onChange: setPage
          }}
          locale={{
            emptyText: (
              <div style={{ padding: 24, color: 'var(--color-muted)' }}>
                <div style={{ marginBottom: 12 }}>暂无博主</div>
                <Space>
                  <Button type="primary" size="small" icon={<PlusOutlined />} onClick={() => navigate('/bloggers/new')}>
                    新建博主
                  </Button>
                  <Button size="small" icon={<UploadOutlined />} onClick={() => navigate('/import')}>
                    批量导入
                  </Button>
                </Space>
              </div>
            )
          }}
        />
      </Card>
    </div>
  );
}

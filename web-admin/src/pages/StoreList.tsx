import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Cascader, Input, message, Popconfirm, Select, Space, Table } from 'antd';
import {
  CheckCircleOutlined,
  PlusOutlined,
  PauseCircleOutlined,
  SearchOutlined,
  UploadOutlined
} from '@ant-design/icons';
import PageHeader from '../components/PageHeader';
import ErrorState from '../components/ErrorState';
import { getStore, listStores, setStoreStatus } from '../services/api';
import type { Store } from '../models/store';
import type { CatalogStatus } from '../models/catalog';
import { buildStoreColumns } from './storeColumns';
import type { StoreRow } from './storeColumns';
import { REGION_TREE } from '../data/regions';
import { matchesRegionPrefix } from '../services/region-path';

const PAGE_SIZE = 20;
const CATEGORIES = ['美食', '小吃', '饮品', '正餐', '甜品', '其他'];

/** 门店列表：筛选 + 表格 + 状态 Badge + 批量操作（page-prompts §6） */
export default function StoreList() {
  const navigate = useNavigate();
  const [rows, setRows] = useState<StoreRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [status, setStatus] = useState<CatalogStatus | undefined>(undefined);
  const [category, setCategory] = useState<string | undefined>(undefined);
  const [cityFilter, setCityFilter] = useState<string[]>([]);
  const [keyword, setKeyword] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<React.Key[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listStores({ page, pageSize: PAGE_SIZE, status });
      const enriched = await Promise.all(
        data.items.map(async (item) => {
          try {
            const detail: Store = await getStore(item.id);
            return {
              ...item,
              category: detail.category,
              cityName: detail.cityName,
              address: detail.address,
              averagePriceCents: detail.averagePriceCents,
              tags: detail.tags
            };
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
    if (category) result = result.filter((r) => r.category === category);
    if (cityFilter.length > 0) result = result.filter((r) => matchesRegionPrefix(r.cityName ?? '', cityFilter));
    if (keyword.trim()) {
      const k = keyword.trim().toLowerCase();
      result = result.filter((r) => r.name.toLowerCase().includes(k) || (r.address ?? '').toLowerCase().includes(k));
    }
    return result;
  }, [rows, category, cityFilter, keyword]);

  const applyStatus = async (ids: string[], next: 'published' | 'offline', label: string) => {
    for (const id of ids) {
      try {
        const current = rows.find((r) => r.id === id);
        await setStoreStatus(id, next, current?.revision ?? 0);
      } catch (err) {
        message.error(`${label}失败：${err instanceof Error ? err.message : '未知错误'}`);
        return;
      }
    }
    message.success(`已${label} ${ids.length} 条`);
    void load();
  };

  if (error) {
    return (
      <div className="admin-page">
        <PageHeader title="门店管理" />
        <ErrorState message={error} onRetry={() => void load()} />
      </div>
    );
  }

  return (
    <div className="admin-page">
      <PageHeader
        title="门店管理"
        subtitle="管理平台收录门店"
        extra={
          <Space>
            <Button icon={<UploadOutlined />} onClick={() => navigate('/import')}>
              批量导入
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/stores/new')}>
              新建门店
            </Button>
          </Space>
        }
      />

      <Card style={{ marginBottom: 16 }} styles={{ body: { padding: 16 } }}>
        <Space wrap size={12}>
          <Select
            placeholder="状态"
            allowClear
            style={{ width: 130 }}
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
          <Select
            placeholder="分类"
            allowClear
            style={{ width: 130 }}
            value={category}
            onChange={(v) => {
              setCategory(v);
              setPage(1);
            }}
            options={CATEGORIES.map((c) => ({ value: c, label: c }))}
          />
          <Cascader
            placeholder="城市"
            allowClear
            showSearch
            style={{ width: 200 }}
            value={cityFilter}
            onChange={(v) => {
              setCityFilter((v ?? []) as string[]);
              setPage(1);
            }}
            options={REGION_TREE}
            changeOnSelect
          />
          <Input.Search
            placeholder="搜索名称 / 地址"
            allowClear
            prefix={<SearchOutlined />}
            style={{ width: 240 }}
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
            <Popconfirm title="批量发布所选门店？" onConfirm={() => void applyStatus(selectedKeys as string[], 'published', '发布')}>
              <Button size="small" icon={<CheckCircleOutlined />}>批量发布</Button>
            </Popconfirm>
            <Popconfirm title="批量下线所选门店？" onConfirm={() => void applyStatus(selectedKeys as string[], 'offline', '下线')}>
              <Button size="small" icon={<PauseCircleOutlined />}>批量下线</Button>
            </Popconfirm>
            <Button size="small" type="text" onClick={() => setSelectedKeys([])}>清空</Button>
          </Space>
        </Card>
      ) : null}

      <Card>
        <Table<StoreRow>
          rowKey="id"
          columns={buildStoreColumns({ navigate, onApplyStatus: applyStatus })}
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
                <div style={{ marginBottom: 12 }}>暂无门店</div>
                <Space>
                  <Button type="primary" size="small" icon={<PlusOutlined />} onClick={() => navigate('/stores/new')}>
                    新建门店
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

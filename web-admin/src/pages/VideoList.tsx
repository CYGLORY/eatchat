import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Image, message, Select, Space, Table, Tag } from 'antd';
import type { TableProps } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import PageHeader from '../components/PageHeader';
import ErrorState from '../components/ErrorState';
import StatusBadge from '../components/StatusBadge';
import { getVideo, listBloggers, listVideos, setVideoStatus } from '../services/api';
import type { CatalogStatus } from '../models/catalog';
import type { VisitVideo, VisitVideoSummary } from '../models/visit-video';

const PAGE_SIZE = 20;

interface VideoRow extends VisitVideoSummary {
  title?: string;
  coverPath?: string;
  bloggerId?: string;
  storeIds?: string[];
}

/** 探店视频列表：筛选（博主/状态）+ 分页 + 状态操作（page-prompts §7） */
export default function VideoList() {
  const navigate = useNavigate();
  const [rows, setRows] = useState<VideoRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [status, setStatus] = useState<CatalogStatus | undefined>(undefined);
  const [bloggerFilter, setBloggerFilter] = useState<string | undefined>(undefined);
  const [bloggerOptions, setBloggerOptions] = useState<{ value: string; label: string }[]>([]);
  const [storeNameByVideo, setStoreNameByVideo] = useState<Record<string, string>>({});

  const loadBloggerOptions = useCallback(async () => {
    try {
      const items: { value: string; label: string }[] = [];
      for (let p = 1; p <= 8; p += 1) {
        const result = await listBloggers({ page: p, pageSize: 50 });
        items.push(...result.items.map((b) => ({ value: b.id, label: b.name })));
        if (!result.hasMore) break;
      }
      setBloggerOptions(items);
    } catch {
      // 博主筛选加载失败不阻塞列表
    }
  }, []);

  useEffect(() => {
    void loadBloggerOptions();
  }, [loadBloggerOptions]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listVideos({ page, pageSize: PAGE_SIZE, status });
      const enriched: VideoRow[] = await Promise.all(
        data.items.map(async (item) => {
          try {
            const detail: VisitVideo = await getVideo(item.id);
            return {
              ...item,
              title: detail.title,
              coverPath: detail.coverPath,
              bloggerId: detail.bloggerId,
              storeIds: detail.storeIds
            };
          } catch {
            return { ...item, bloggerId: '', storeIds: [] };
          }
        })
      );
      const names: Record<string, string> = {};
      enriched.forEach((row) => {
        if (row.bloggerId) {
          const blogger = bloggerOptions.find((b) => b.value === row.bloggerId);
          if (blogger) names[row.id] = blogger.label;
        }
      });
      setRows(enriched);
      setStoreNameByVideo(names);
      setHasMore(data.hasMore);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [page, status, bloggerOptions]);

  useEffect(() => {
    void load();
  }, [load]);

  const visibleRows = useMemo(() => {
    if (!bloggerFilter) return rows;
    return rows.filter((r) => r.bloggerId === bloggerFilter);
  }, [rows, bloggerFilter]);

  const applyStatus = async (ids: string[], next: 'published' | 'offline', label: string) => {
    for (const id of ids) {
      try {
        const current = rows.find((r) => r.id === id);
        await setVideoStatus(id, next, current?.revision ?? 0);
      } catch (err) {
        message.error(`${label}失败：${err instanceof Error ? err.message : '未知错误'}`);
        return;
      }
    }
    message.success(`已${label} ${ids.length} 条`);
    void load();
  };

  const columns: TableProps<VideoRow>['columns'] = [
    {
      title: '封面',
      dataIndex: 'coverPath',
      width: 96,
      render: (v?: string) => (
        <Image
          width={72}
          height={44}
          style={{ objectFit: 'cover', borderRadius: 6 }}
          src={v}
          fallback="/assets/cover-fallback.png"
        />
      )
    },
    { title: '标题', dataIndex: 'title', ellipsis: true, render: (v?: string) => v || '-' },
    { title: 'BV 号', dataIndex: 'bvid', width: 130, render: (v: string) => <Tag style={{ fontFamily: 'monospace' }}>{v}</Tag> },
    {
      title: '博主',
      key: 'bloggerId',
      width: 160,
      render: (_, row) => storeNameByVideo[row.id] || '-'
    },
    {
      title: '门店数',
      key: 'storeCount',
      width: 80,
      align: 'right',
      render: (_, row) => <span className="num">{row.storeIds?.length ?? 0}</span>
    },
    { title: '状态', dataIndex: 'status', width: 100, render: (s: CatalogStatus) => <StatusBadge status={s} /> },
    {
      title: '操作',
      key: 'actions',
      width: 100,
      render: (_, row) => (
        <Space size={0}>
          <Button type="link" size="small" onClick={() => navigate(`/videos/${row.id}`)}>编辑</Button>
          {row.status !== 'published' ? (
            <Button type="link" size="small" onClick={() => void applyStatus([row.id], 'published', '发布')}>发布</Button>
          ) : null}
          {row.status !== 'offline' ? (
            <Button type="link" size="small" onClick={() => void applyStatus([row.id], 'offline', '下线')}>下线</Button>
          ) : null}
        </Space>
      )
    }
  ];

  if (error) {
    return (
      <div className="admin-page">
        <PageHeader title="探店视频" />
        <ErrorState message={error} onRetry={() => void load()} />
      </div>
    );
  }

  return (
    <div className="admin-page">
      <PageHeader
        title="探店视频"
        subtitle="一条视频可关联多家门店"
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/videos/new')}>
            新建视频
          </Button>
        }
      />
      <Card>
        <Space style={{ marginBottom: 16 }} wrap>
          <Select
            allowClear
            style={{ width: 200 }}
            placeholder="状态"
            value={status}
            onChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
            options={[
              { value: 'draft', label: '草稿' },
              { value: 'published', label: '已发布' },
              { value: 'offline', label: '已下线' }
            ]}
          />
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            style={{ width: 220 }}
            placeholder="博主"
            value={bloggerFilter}
            onChange={(v) => {
              setBloggerFilter(v);
              setPage(1);
            }}
            options={bloggerOptions}
          />
        </Space>
        <Table<VideoRow>
          rowKey="id"
          columns={columns}
          dataSource={visibleRows}
          loading={loading}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total: hasMore ? page * PAGE_SIZE + 1 : page * PAGE_SIZE,
            showSizeChanger: false,
            onChange: (next) => setPage(next)
          }}
        />
      </Card>
    </div>
  );
}
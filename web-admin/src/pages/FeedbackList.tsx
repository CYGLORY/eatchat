import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Card,
  Image,
  Input,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message
} from 'antd';
import type { TableProps } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import PageHeader from '../components/PageHeader';
import ErrorState from '../components/ErrorState';
import { listFeedback, reviewFeedback } from '../services/api';
import { resolveCloudFileUrls } from '../services/cloud-storage';
import type { FeedbackItem, FeedbackStatus, FeedbackType } from '../models/feedback';
import { FEEDBACK_STATUS_LABELS, FEEDBACK_TYPE_LABELS } from '../models/feedback';

const PAGE_SIZE = 20;

const STATUS_COLOR: Record<FeedbackStatus, string> = {
  pending: 'orange',
  resolved: 'green',
  rejected: 'default'
};

interface ReviewTarget {
  item: FeedbackItem;
  status: 'resolved' | 'rejected';
}

/** 门店反馈管理：筛选 + 列表 + 处理（标记已处理/已驳回） */
export default function FeedbackList() {
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [status, setStatus] = useState<FeedbackStatus | undefined>(undefined);
  const [keyword, setKeyword] = useState('');
  const [reviewTarget, setReviewTarget] = useState<ReviewTarget | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listFeedback({
        page,
        pageSize: PAGE_SIZE,
        ...(status ? { status } : {})
      });
      setItems(data.items);
      setHasMore(data.hasMore);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [page, status]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const k = keyword.trim().toLowerCase();
    if (!k) return items;
    return items.filter(
      (item) => item.storeName.toLowerCase().includes(k) || item.storeId.toLowerCase().includes(k)
    );
  }, [items, keyword]);

  const openReview = (item: FeedbackItem, next: 'resolved' | 'rejected') => {
    setReviewTarget({ item, status: next });
    setReviewNote('');
  };

  const handleReview = async () => {
    if (!reviewTarget) return;
    setSubmitting(true);
    try {
      await reviewFeedback(reviewTarget.item.id, reviewTarget.status, reviewNote.trim() || undefined);
      message.success(reviewTarget.status === 'resolved' ? '已标记处理' : '已驳回');
      setReviewTarget(null);
      await load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '操作失败');
    } finally {
      setSubmitting(false);
    }
  };

  const columns: TableProps<FeedbackItem>['columns'] = [
    {
      title: '提交时间',
      dataIndex: 'createdAt',
      width: 170,
      render: (t: number) => <span style={{ fontSize: 13 }}>{dayjs(t).format('YYYY-MM-DD HH:mm')}</span>
    },
    {
      title: '门店',
      dataIndex: 'storeName',
      width: 200,
      render: (name: string, row) => (
        <div>
          <div style={{ fontWeight: 500 }}>{name || '—'}</div>
          <div style={{ fontSize: 12, color: 'var(--color-fg-secondary)' }}>{row.storeId}</div>
        </div>
      )
    },
    {
      title: '类型',
      dataIndex: 'type',
      width: 130,
      render: (type: FeedbackType) => <Tag>{FEEDBACK_TYPE_LABELS[type] ?? type}</Tag>
    },
    {
      title: '反馈内容',
      dataIndex: 'description',
      render: (description: string, row) => (
        <Typography.Paragraph style={{ marginBottom: 0, fontSize: 13 }} ellipsis={{ rows: 2 }}>
          {description}
          {row.imagePaths.length > 0 ? `（${row.imagePaths.length} 张图片）` : ''}
        </Typography.Paragraph>
      )
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (value: FeedbackStatus) => (
        <Tag color={STATUS_COLOR[value]}>{FEEDBACK_STATUS_LABELS[value] ?? value}</Tag>
      )
    },
    {
      title: '操作',
      key: 'actions',
      width: 170,
      render: (_value, row) =>
        row.status === 'pending' ? (
          <Space size={8}>
            <Button size="small" type="primary" onClick={() => openReview(row, 'resolved')}>
              已处理
            </Button>
            <Button size="small" danger onClick={() => openReview(row, 'rejected')}>
              驳回
            </Button>
          </Space>
        ) : (
          <span style={{ fontSize: 12, color: 'var(--color-fg-secondary)' }}>
            {row.handledAt ? dayjs(row.handledAt).format('YYYY-MM-DD HH:mm') : '—'}
          </span>
        )
    }
  ];

  if (error) {
    return (
      <div className="admin-page">
        <PageHeader title="门店反馈" />
        <ErrorState message={error} onRetry={() => void load()} />
      </div>
    );
  }

  return (
    <div className="admin-page">
      <PageHeader title="门店反馈" subtitle="查看用户提交的门店纠错反馈并标记处理结果" />

      <Card style={{ marginBottom: 16 }} styles={{ body: { padding: 16 } }}>
        <Space wrap size={12}>
          <Select
            placeholder="处理状态"
            allowClear
            style={{ width: 140 }}
            value={status}
            onChange={(value) => {
              setStatus(value);
              setPage(1);
            }}
            options={(Object.keys(FEEDBACK_STATUS_LABELS) as FeedbackStatus[]).map((value) => ({
              value,
              label: FEEDBACK_STATUS_LABELS[value]
            }))}
          />
          <Input.Search
            placeholder="搜索门店名称或 ID"
            allowClear
            prefix={<SearchOutlined />}
            style={{ width: 260 }}
            onSearch={setKeyword}
          />
          <Button onClick={() => void load()}>刷新</Button>
        </Space>
      </Card>

      <Card>
        <Table<FeedbackItem>
          rowKey="id"
          columns={columns}
          dataSource={visible}
          loading={loading}
          expandable={{
            expandedRowRender: (row) => <FeedbackDetail item={row} />
          }}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total: hasMore ? page * PAGE_SIZE + 1 : visible.length,
            showSizeChanger: false,
            onChange: setPage
          }}
          locale={{ emptyText: '暂无门店反馈' }}
        />
      </Card>

      <Modal
        open={reviewTarget !== null}
        title={reviewTarget?.status === 'resolved' ? '标记为已处理' : '驳回反馈'}
        okText="确认"
        cancelText="取消"
        confirmLoading={submitting}
        onOk={() => void handleReview()}
        onCancel={() => setReviewTarget(null)}
      >
        <p style={{ marginBottom: 8 }}>
          门店：{reviewTarget?.item.storeName || reviewTarget?.item.storeId}
        </p>
        <Input.TextArea
          rows={3}
          maxLength={300}
          showCount
          value={reviewNote}
          placeholder="处理备注（可选）"
          onChange={(e) => setReviewNote(e.target.value)}
        />
      </Modal>
    </div>
  );
}

function FeedbackDetail({ item }: { item: FeedbackItem }) {
  const [urls, setUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    if (item.imagePaths.length === 0) return;
    resolveCloudFileUrls(item.imagePaths)
      .then(setUrls)
      .catch(() => undefined);
  }, [item.imagePaths]);

  return (
    <div style={{ fontSize: 13, lineHeight: 1.8 }}>
      <div>
        <strong>门店 ID：</strong>
        {item.storeId}
      </div>
      <div>
        <strong>完整内容：</strong>
        {item.description}
      </div>
      {item.handleNote ? (
        <div>
          <strong>处理备注：</strong>
          {item.handleNote}
        </div>
      ) : null}
      <div style={{ marginTop: 8 }}>
        <Space wrap>
          {item.imagePaths.map((fileId) =>
            urls[fileId] ? (
              <Image key={fileId} width={96} height={96} src={urls[fileId]} style={{ objectFit: 'cover', borderRadius: 6 }} />
            ) : (
              <span key={fileId} style={{ color: 'var(--color-fg-secondary)' }}>{fileId}</span>
            )
          )}
        </Space>
      </div>
    </div>
  );
}

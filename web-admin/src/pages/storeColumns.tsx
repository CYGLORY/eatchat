import { Button, Dropdown, Space, Tag, Tooltip } from 'antd';
import type { MenuProps, TableProps } from 'antd';
import { CheckCircleOutlined, MoreOutlined, PauseCircleOutlined } from '@ant-design/icons';
import StatusBadge from '../components/StatusBadge';
import type { StoreSummary } from '../models/store';
import type { CatalogStatus } from '../models/catalog';

export interface StoreRow extends StoreSummary {
  category?: string;
  cityName?: string;
  address?: string;
  averagePriceCents?: number | null;
  tags?: string[];
}

export interface StoreColumnsOptions {
  navigate: (path: string) => void;
  onApplyStatus: (ids: string[], next: 'published' | 'offline', label: string) => void;
}

/** 门店列表列定义（抽出以控制页面文件体积） */
export function buildStoreColumns(opts: StoreColumnsOptions): TableProps<StoreRow>['columns'] {
  const menuFor = (row: StoreRow): MenuProps => ({
    items: [
      ...(row.status !== 'published'
        ? [{ key: 'publish', icon: <CheckCircleOutlined />, label: '发布' }]
        : []),
      ...(row.status !== 'offline'
        ? [{ key: 'offline', icon: <PauseCircleOutlined />, label: '下线' }]
        : [])
    ],
    onClick: ({ key }) => {
      if (key === 'publish') opts.onApplyStatus([row.id], 'published', '发布');
      else if (key === 'offline') opts.onApplyStatus([row.id], 'offline', '下线');
    }
  });

  return [
    {
      title: '门店',
      dataIndex: 'name',
      render: (name: string, row) => (
        <Space direction="vertical" size={0}>
          <span style={{ fontWeight: 500, color: 'var(--color-fg)' }}>{name}</span>
          {row.category ? <Tag style={{ marginTop: 2 }}>{row.category}</Tag> : null}
        </Space>
      )
    },
    {
      title: '城市',
      dataIndex: 'cityName',
      width: 110,
      render: (v?: string) => <span>{v ?? '-'}</span>
    },
    {
      title: '地址',
      dataIndex: 'address',
      ellipsis: true,
      render: (v?: string) =>
        v ? (
          <Tooltip title={v}>
            <span style={{ color: 'var(--color-fg-secondary)' }}>{v}</span>
          </Tooltip>
        ) : (
          <span style={{ color: 'var(--color-meta)' }}>-</span>
        )
    },
    {
      title: '均价',
      dataIndex: 'averagePriceCents',
      align: 'right',
      width: 120,
      render: (v?: number | null) => {
        if (v === undefined || v === null) {
          return <span style={{ color: 'var(--color-meta)' }}>-</span>;
        }
        const yuan = v / 100;
        const text = Number.isInteger(yuan)
          ? String(yuan)
          : yuan.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
        return (
          <span className="num">
            {text} 元
          </span>
        );
      }
    },
    {
      title: '标签',
      dataIndex: 'tags',
      width: 200,
      render: (list?: string[]) => {
        const items = list ?? [];
        return (
          <Space size={4} wrap>
            {items.slice(0, 3).map((t) => (
              <Tag key={t} style={{ marginInlineEnd: 0 }}>{t}</Tag>
            ))}
            {items.length > 3 ? <Tag style={{ marginInlineEnd: 0 }}>+{items.length - 3}</Tag> : null}
          </Space>
        );
      }
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (s: CatalogStatus) => <StatusBadge status={s} />
    },
    {
      title: '操作',
      key: 'actions',
      width: 140,
      render: (_, row) => (
        <Space size={0}>
          <Button type="link" size="small" onClick={() => opts.navigate(`/stores/${row.id}`)}>
            编辑
          </Button>
          <Dropdown menu={menuFor(row)}>
            <Button type="text" size="small" icon={<MoreOutlined />} />
          </Dropdown>
        </Space>
      )
    }
  ];
}

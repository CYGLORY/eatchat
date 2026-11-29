import { Avatar, Button, Dropdown, Space } from 'antd';
import type { MenuProps, TableProps } from 'antd';
import { CheckCircleOutlined, MoreOutlined, PauseCircleOutlined } from '@ant-design/icons';
import StatusBadge from '../components/StatusBadge';
import type { BloggerSummary } from '../models/blogger';
import type { CatalogStatus } from '../models/catalog';

export interface BloggerRow extends BloggerSummary {
  followerCount?: number;
  regions?: string[];
}

export interface BloggerColumnsOptions {
  navigate: (path: string) => void;
  onApplyStatus: (ids: string[], next: 'published' | 'offline', label: string) => void;
}

/** 博主列表列定义（抽出以控制页面文件体积） */
export function buildBloggerColumns(opts: BloggerColumnsOptions): TableProps<BloggerRow>['columns'] {
  const menuFor = (row: BloggerRow): MenuProps => ({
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
      title: '博主',
      dataIndex: 'name',
      render: (name: string) => (
        <Space>
          <Avatar size={32} style={{ background: 'var(--color-primary-bg)', color: 'var(--color-primary)' }}>
            {(name || '?').slice(0, 1)}
          </Avatar>
          <span style={{ fontWeight: 500, color: 'var(--color-fg)' }}>{name}</span>
        </Space>
      )
    },
    {
      title: '粉丝数',
      dataIndex: 'followerCount',
      align: 'right',
      width: 140,
      render: (count?: number) =>
        count === undefined ? (
          <span style={{ color: 'var(--color-meta)' }}>-</span>
        ) : (
          <span className="num">{count.toLocaleString()}</span>
        )
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 110,
      render: (s: CatalogStatus) => <StatusBadge status={s} />
    },
    {
      title: '更新时间',
      dataIndex: 'updatedAt',
      width: 170,
      render: (t: number) => (
        <span style={{ color: 'var(--color-muted)', fontSize: 13 }}>{new Date(t).toLocaleString('zh-CN')}</span>
      )
    },
    {
      title: '操作',
      key: 'actions',
      width: 140,
      render: (_, row) => (
        <Space size={0}>
          <Button type="link" size="small" onClick={() => opts.navigate(`/bloggers/${row.id}`)}>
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

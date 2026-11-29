import { useEffect, useMemo, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Avatar, Breadcrumb, Dropdown, Layout, Menu, Modal, Space } from 'antd';
import type { MenuProps } from 'antd';
import {
  ApiOutlined,
  CommentOutlined,
  DashboardOutlined,
  HistoryOutlined,
  ImportOutlined,
  KeyOutlined,
  LogoutOutlined,
  PictureOutlined,
  PlaySquareOutlined,
  ShopOutlined,
  TeamOutlined,
  UserOutlined,
  UsergroupAddOutlined
} from '@ant-design/icons';
import { signOut } from '../services/cloudbase';
import { getCapabilities } from '../services/api';
import type { AdminCapabilities } from '../models/api';
import { getDisplayName } from '../services/session';

const { Sider, Header, Content } = Layout;

const MENU_ITEMS: MenuProps['items'] = [
  { key: '/dashboard', icon: <DashboardOutlined />, label: <Link to="/dashboard">概览</Link> },
  {
    key: 'content',
    icon: <TeamOutlined />,
    label: '内容管理',
    children: [
      { key: '/bloggers', icon: <UserOutlined />, label: <Link to="/bloggers">博主</Link> },
      { key: '/stores', icon: <ShopOutlined />, label: <Link to="/stores">门店</Link> },
      { key: '/videos', icon: <PlaySquareOutlined />, label: <Link to="/videos">探店视频</Link> },
      { key: '/images', icon: <PictureOutlined />, label: <Link to="/images">图片</Link> }
    ]
  },
  {
    key: 'interaction',
    icon: <CommentOutlined />,
    label: '用户互动',
    children: [
      { key: '/feedback', icon: <CommentOutlined />, label: <Link to="/feedback">门店反馈</Link> }
    ]
  },
  {
    key: 'tools',
    icon: <ImportOutlined />,
    label: '数据工具',
    children: [
      { key: '/import', icon: <ImportOutlined />, label: <Link to="/import">批量导入</Link> },
      { key: '/capture', icon: <ApiOutlined />, label: <Link to="/capture">B站一键采集</Link> }
    ]
  },
  {
    key: 'system',
    icon: <HistoryOutlined />,
    label: '系统',
    children: [
      { key: '/audit-logs', icon: <HistoryOutlined />, label: <Link to="/audit-logs">审计日志</Link> },
      { key: '/admins', icon: <UsergroupAddOutlined />, label: <Link to="/admins">管理员</Link> },
      { key: '/change-password', icon: <KeyOutlined />, label: <Link to="/change-password">修改密码</Link> }
    ]
  }
];

const BREADCRUMB: Record<string, { title: string; parent?: string }> = {
  '/dashboard': { title: '概览' },
  '/bloggers': { title: '博主管理', parent: '内容管理' },
  '/stores': { title: '门店管理', parent: '内容管理' },
  '/videos': { title: '探店视频', parent: '内容管理' },
  '/images': { title: '图片管理', parent: '内容管理' },
  '/import': { title: '批量导入', parent: '数据工具' },
  '/capture': { title: 'B站一键采集', parent: '数据工具' },
  '/feedback': { title: '门店反馈', parent: '用户互动' },
  '/audit-logs': { title: '审计日志', parent: '系统' },
  '/admins': { title: '管理员管理', parent: '系统' },
  '/change-password': { title: '修改密码', parent: '系统' }
};

/** 布局骨架：240px 分组侧导航 + 顶栏面包屑 + 用户菜单（page-prompts §2） */
export default function AppLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const [capabilities, setCapabilities] = useState<AdminCapabilities | null>(null);
  const [displayName, setDisplayName] = useState('管理员');

  useEffect(() => {
    setDisplayName(getDisplayName());
    getCapabilities()
      .then(setCapabilities)
      .catch(() => undefined);
  }, []);

  const selectedKey = useMemo(() => {
    const path = location.pathname;
    if (path.startsWith('/bloggers')) return '/bloggers';
    if (path.startsWith('/stores')) return '/stores';
    if (path.startsWith('/videos')) return '/videos';
    if (path.startsWith('/images')) return '/images';
    if (path.startsWith('/import')) return '/import';
    if (path.startsWith('/capture')) return '/capture';
    if (path.startsWith('/feedback')) return '/feedback';
    if (path.startsWith('/audit-logs')) return '/audit-logs';
    if (path.startsWith('/admins')) return '/admins';
    if (path.startsWith('/change-password')) return '/change-password';
    return '/dashboard';
  }, [location.pathname]);

  const breadcrumbItems = useMemo(() => {
    const info = BREADCRUMB[selectedKey];
    if (!info) return [{ title: selectedKey }];
    const items: Array<{ title: React.ReactNode }> = [];
    if (info.parent) items.push({ title: info.parent });
    items.push({ title: info.title });
    return items;
  }, [selectedKey]);

  const userMenu: MenuProps['items'] = [
    {
      key: 'role',
      icon: <UserOutlined />,
      label: capabilities?.role === 'super_admin' ? '超级管理员' : '内容管理员',
      disabled: true
    },
    { type: 'divider' },
    { key: 'logout', icon: <LogoutOutlined />, label: '退出登录', danger: true }
  ];

  const onUserMenuClick: MenuProps['onClick'] = ({ key }) => {
    if (key === 'logout') {
      Modal.confirm({
        title: '退出登录',
        content: '确定要退出当前账号吗？',
        okText: '退出',
        cancelText: '取消',
        onOk: async () => {
          await signOut();
          navigate('/login', { replace: true });
        }
      });
    }
  };

  const avatarText = (displayName || '管').slice(0, 1).toUpperCase();

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider
        width={240}
        theme="light"
        style={{ borderRight: '1px solid var(--color-border-soft)' }}
      >
        <div
          style={{
            height: 56,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '0 20px',
            borderBottom: '1px solid var(--color-border-soft)'
          }}
        >
          <span
            style={{
              width: 26,
              height: 26,
              borderRadius: 6,
              background: 'var(--color-primary)',
              color: '#fff',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 600,
              fontSize: 14
            }}
          >
            吃
          </span>
          <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--color-fg)' }}>吃点啥管理平台</span>
        </div>
        <Menu
          mode="inline"
          items={MENU_ITEMS}
          selectedKeys={[selectedKey]}
          style={{ borderInlineEnd: 'none', padding: '8px 0' }}
        />
      </Sider>
      <Layout>
        <Header
          style={{
            height: 56,
            lineHeight: '56px',
            padding: '0 24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottom: '1px solid var(--color-border-soft)'
          }}
        >
          <Breadcrumb items={breadcrumbItems} />
          <Dropdown menu={{ items: userMenu, onClick: onUserMenuClick }} placement="bottomRight">
            <Space style={{ cursor: 'pointer' }}>
              <Avatar size={28} style={{ background: 'var(--color-primary)' }}>
                {avatarText}
              </Avatar>
              <span style={{ fontSize: 14, color: 'var(--color-fg)' }}>{displayName}</span>
            </Space>
          </Dropdown>
        </Header>
        <Content style={{ background: 'var(--color-bg)' }}>
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  );
}

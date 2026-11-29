import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, Form, Input, message, Modal, Result, Select, Space, Table, Tag, type TableProps } from 'antd';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import PageHeader from '../components/PageHeader';
import ErrorState from '../components/ErrorState';
import {
  createAdmin,
  createOperationId,
  getCapabilities,
  listAdmins,
  resetAdminPassword,
  updateAdmin
} from '../services/api';
import type {
  AdminCapabilities,
  AdminIdentity,
  AdminIdentityKind,
  AdminListItem,
  AdminListPage,
  AdminRole,
  AdminStatus
} from '../models/api';

const PAGE_SIZE = 20;

const ROLE_LABEL: Record<AdminRole, string> = {
  super_admin: '超级管理员',
  catalog_admin: '内容管理员'
};
const STATUS_LABEL: Record<AdminStatus, string> = {
  enabled: '启用',
  disabled: '禁用'
};
const IDENTITY_LABEL: Record<AdminIdentityKind, string> = {
  web: 'Web',
  wx: '微信'
};

const ROLE_OPTIONS = [
  { value: 'super_admin', label: '超级管理员' },
  { value: 'catalog_admin', label: '内容管理员' }
];
const STATUS_OPTIONS = [
  { value: 'enabled', label: '启用' },
  { value: 'disabled', label: '禁用' }
];

function formatTime(ts: number): string {
  if (!ts) return '-';
  return new Date(ts).toLocaleString('zh-CN');
}

type ModalState =
  | { type: 'create' }
  | { type: 'edit'; item: AdminListItem }
  | { type: 'reset'; item: AdminListItem }
  | null;

/** 管理员管理：仅超级管理员可见；列表 + 新建 / 编辑角色状态 / 重置密码（对齐小程序端 admin-manage） */
export default function AdminList() {
  const [rows, setRows] = useState<AdminListItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [capabilities, setCapabilities] = useState<AdminCapabilities | null>(null);
  const [modal, setModal] = useState<ModalState>(null);
  const [submitting, setSubmitting] = useState(false);

  const [createForm] = Form.useForm<{ kind: 'web' | 'wx'; identityValue: string; role: AdminRole; status: AdminStatus }>();
  const [editForm] = Form.useForm<{ role: AdminRole; status: AdminStatus }>();
  const [resetForm] = Form.useForm<{ password: string }>();

  const load = useCallback(async (targetPage: number) => {
    setLoading(true);
    setError(null);
    try {
      const data: AdminListPage = await listAdmins({ page: targetPage, pageSize: PAGE_SIZE });
      setRows(data.items);
      setPage(data.page);
      setHasMore(data.hasMore);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void getCapabilities().then(setCapabilities).catch(() => undefined);
    void load(1);
  }, [load]);

  const isSuperAdmin = capabilities?.role === 'super_admin';
  const editItem = modal?.type === 'edit' ? modal.item : null;

  const columns = useMemo<TableProps<AdminListItem>['columns']>(() => [
    {
      title: '账号标识',
      key: 'id',
      render: (_, item) => (
        <Space direction="vertical" size={2}>
          <span style={{ fontFamily: 'monospace' }}>{item.id.slice(0, 10)}…</span>
          <Tag>{item.identityKind ? IDENTITY_LABEL[item.identityKind] : '未知'}</Tag>
        </Space>
      )
    },
    {
      title: '角色',
      dataIndex: 'role',
      key: 'role',
      render: (role: AdminRole) => (
        <Tag color={role === 'super_admin' ? 'gold' : 'blue'}>{ROLE_LABEL[role]}</Tag>
      )
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      render: (status: AdminStatus) => (
        <Tag color={status === 'enabled' ? 'green' : 'default'}>{STATUS_LABEL[status]}</Tag>
      )
    },
    { title: '创建时间', dataIndex: 'createdAt', key: 'createdAt', render: formatTime },
    { title: '更新时间', dataIndex: 'updatedAt', key: 'updatedAt', render: formatTime },
    {
      title: '操作',
      key: 'actions',
      render: (_, item) => (
        <Space>
          <Button size="small" disabled={item.isSelf || !isSuperAdmin} onClick={() => setModal({ type: 'edit', item })}>
            编辑
          </Button>
          <Button
            size="small"
            icon={<ReloadOutlined />}
            disabled={item.isSelf || !item.canResetPassword || !isSuperAdmin}
            onClick={() => setModal({ type: 'reset', item })}
          >
            重置密码
          </Button>
        </Space>
      )
    }
  ], [isSuperAdmin]);

  const handleCreate = async () => {
    const values = await createForm.validateFields();
    const identityValue = values.identityValue.trim();
    if (!identityValue) {
      message.error('请填写账号标识');
      return;
    }
    const identity: AdminIdentity = values.kind === 'web'
      ? { kind: 'web', uid: identityValue }
      : { kind: 'wx', openId: identityValue };
    setSubmitting(true);
    try {
      await createAdmin({
        identity,
        role: values.role,
        status: values.status,
        operationId: createOperationId('create-admin'),
        confirmedProduction: true
      });
      message.success('管理员已创建');
      setModal(null);
      await load(1);
    } catch (err) {
      message.error(err instanceof Error ? err.message : '创建失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEdit = async () => {
    const values = await editForm.validateFields();
    if (!editItem) return;
    setSubmitting(true);
    try {
      await updateAdmin({
        id: editItem.id,
        role: values.role,
        status: values.status,
        operationId: createOperationId('update-admin'),
        confirmedProduction: true
      });
      message.success('已保存');
      setModal(null);
      await load(page);
    } catch (err) {
      message.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = async () => {
    const values = await resetForm.validateFields();
    if (values.password.length < 8 || values.password.length > 32) {
      message.error('密码需为 8-32 位');
      return;
    }
    const target = modal?.type === 'reset' ? modal.item : null;
    if (!target) return;
    setSubmitting(true);
    try {
      await resetAdminPassword({
        id: target.id,
        password: values.password,
        operationId: createOperationId('reset-admin'),
        confirmedProduction: true
      });
      message.success('密码已重置');
      setModal(null);
    } catch (err) {
      message.error(err instanceof Error ? err.message : '重置失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleModalOk = () => {
    if (modal?.type === 'create') void handleCreate();
    else if (modal?.type === 'edit') void handleEdit();
    else if (modal?.type === 'reset') void handleReset();
  };

  if (capabilities && !isSuperAdmin) {
    return (
      <div className="admin-page">
        <PageHeader title="管理员管理" />
        <Result status="403" title="无权限" subTitle="只有超级管理员可以管理管理员账号" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="admin-page">
        <PageHeader title="管理员管理" />
        <ErrorState message={error} onRetry={() => void load(1)} />
      </div>
    );
  }

  return (
    <div className="admin-page">
      <PageHeader
        title="管理员管理"
        subtitle="管理后台管理员账号、角色与密码"
        extra={
          <Button type="primary" icon={<PlusOutlined />} disabled={!isSuperAdmin} onClick={() => setModal({ type: 'create' })}>
            新建管理员
          </Button>
        }
      />

      <Card>
        <Table<AdminListItem>
          rowKey="id"
          columns={columns}
          dataSource={rows}
          loading={loading}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total: hasMore ? page * PAGE_SIZE + 1 : rows.length,
            showSizeChanger: false,
            onChange: (p) => void load(p)
          }}
          locale={{
            emptyText: (
              <div style={{ padding: 24, color: 'var(--color-muted)' }}>
                {isSuperAdmin ? '暂无管理员' : '仅超级管理员可查看'}
              </div>
            )
          }}
        />
      </Card>

      <Modal
        title={
          modal?.type === 'create'
            ? '新建管理员'
            : modal?.type === 'edit'
              ? '编辑管理员权限'
              : '重置管理员密码'
        }
        open={modal !== null}
        onCancel={() => setModal(null)}
        onOk={handleModalOk}
        confirmLoading={submitting}
        destroyOnClose
        okText="确定"
        cancelText="取消"
      >
        {modal?.type === 'create' && (
          <Form
            form={createForm}
            layout="vertical"
            initialValues={{ kind: 'web', role: 'catalog_admin', status: 'enabled' }}
          >
            <Form.Item label="账号类型" name="kind" rules={[{ required: true }]}>
              <Select
                options={[
                  { value: 'web', label: 'Web 账号 (UID)' },
                  { value: 'wx', label: '微信账号 (OpenID)' }
                ]}
              />
            </Form.Item>
            <Form.Item label="账号标识" name="identityValue" rules={[{ required: true, message: '请填写 UID 或 OpenID' }]}>
              <Input placeholder="Web UID 或 微信 OpenID" />
            </Form.Item>
            <Form.Item label="角色" name="role" rules={[{ required: true }]}>
              <Select options={ROLE_OPTIONS} />
            </Form.Item>
            <Form.Item label="状态" name="status" rules={[{ required: true }]}>
              <Select options={STATUS_OPTIONS} />
            </Form.Item>
          </Form>
        )}

        {modal?.type === 'edit' && editItem && (
          <Form form={editForm} layout="vertical" key={editItem.id} initialValues={{ role: editItem.role, status: editItem.status }}>
            <Form.Item label="角色" name="role" rules={[{ required: true }]}>
              <Select options={ROLE_OPTIONS} />
            </Form.Item>
            <Form.Item label="状态" name="status" rules={[{ required: true }]}>
              <Select options={STATUS_OPTIONS} />
            </Form.Item>
            <p style={{ color: 'var(--color-muted)', fontSize: 12, margin: 0 }}>
              不能修改自己的账号；不能停用或降级最后一个启用的超级管理员。
            </p>
          </Form>
        )}

        {modal?.type === 'reset' && (
          <Form form={resetForm} layout="vertical">
            <Form.Item label="新密码" name="password" rules={[{ required: true, message: '请输入 8-32 位新密码' }]}>
              <Input.Password placeholder="8-32 位" />
            </Form.Item>
          </Form>
        )}
      </Modal>
    </div>
  );
}

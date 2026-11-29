import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Form,
  Input,
  InputNumber,
  message,
  Modal,
  Select,
  Skeleton,
  Space,
  Tag
} from 'antd';
import { ArrowLeftOutlined, CloudUploadOutlined, SaveOutlined } from '@ant-design/icons';
import PageHeader from '../components/PageHeader';
import ErrorState from '../components/ErrorState';
import StatusBadge from '../components/StatusBadge';
import CloudImagePicker from '../components/CloudImagePicker';
import { deleteBlogger, getBlogger, getStore, listStores, saveBlogger, resolveImport, setBloggerStatus } from '../services/api';
import type { Blogger, BloggerDraft } from '../models/blogger';
import type { StoreSummary } from '../models/store';

interface FormValues {
  name: string;
  platformAccountId: string;
  platformUrl?: string;
  avatarPath?: string;
  followerCount?: number;
  bio?: string;
  storeIds?: string[];
}

/** 博主编辑/新建：主表单 + 状态面板 + 乐观锁（page-prompts §5） */
export default function BloggerEdit() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === 'new' || !id;
  const navigate = useNavigate();
  const [form] = Form.useForm<FormValues>();
  const [blogger, setBlogger] = useState<Blogger | null>(null);
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [storeOptions, setStoreOptions] = useState<{ id: string; name: string }[]>([]);

  const load = useCallback(async () => {
    if (isNew) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getBlogger(id as string);
      setBlogger(data);
      form.setFieldsValue({
        name: data.name,
        platformAccountId: data.platformAccountId,
        platformUrl: data.platformUrl,
        avatarPath: data.avatarPath,
        followerCount: data.followerCount,
        bio: data.bio,
        storeIds: data.storeIds
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [id, isNew, form]);

  /** 加载全量已发布门店作为绑定候选；已绑定但不在候选中的门店（下线/草稿）按 id 补全名称 */
  const loadStoreOptions = useCallback(async () => {
    try {
      const summaries: StoreSummary[] = [];
      for (let page = 1; page <= 8; page += 1) {
        const result = await listStores({ page, pageSize: 50, status: 'published' });
        summaries.push(...result.items);
        if (!result.hasMore) break;
      }
      const known = new Set(summaries.map((s) => s.id));
      const bound = blogger?.storeIds ?? [];
      const missing = bound.filter((storeId) => !known.has(storeId));
      const extra = await Promise.all(
        missing.map((storeId) => getStore(storeId).catch(() => null))
      );
      const options = [
        ...summaries.map((s) => ({ id: s.id, name: s.name })),
        ...extra
          .filter((store): store is NonNullable<typeof store> => store !== null)
          .map((store) => ({ id: store.id, name: store.name }))
      ];
      setStoreOptions(options);
    } catch {
      // 绑定候选加载失败不阻塞表单，仅影响选择范围
    }
  }, [blogger]);

  useEffect(() => {
    void loadStoreOptions();
  }, [loadStoreOptions]);

  useEffect(() => {
    void load();
  }, [load]);

  const draftFromValues = useMemo(
    () => (values: FormValues, existing: Blogger | null): BloggerDraft => {
      const uid = values.platformAccountId.trim();
      return {
        id: existing?.id,
        name: values.name.trim(),
        bio: values.bio ?? '',
        avatarPath: values.avatarPath?.trim() ?? '',
        platform: 'bilibili',
        platformAccountId: uid,
        platformUrl: values.platformUrl?.trim() || `https://space.bilibili.com/${uid}`,
        followerCount: values.followerCount ?? 0,
        followerCountUpdatedAt: Date.now(),
        regions: [],
        storeIds: (values.storeIds ?? []).filter(Boolean),
        dataSource: 'manual-web'
      };
    },
    []
  );

  const onSave = async () => {
    const values = await form.validateFields();
    setSaving(true);
    try {
      if (isNew) {
        // 新建：唯一键 platformAccountId+name 预检，命中则阻止
        const pre = await resolveImport('blogger', [
          { rowIndex: 0, platformAccountId: values.platformAccountId.trim(), name: values.name.trim() }
        ]);
        const hit = pre.results.find((r) => r.exists);
        if (hit) {
          message.warning('该平台账号（UID）已存在，请勿重复建档');
          setSaving(false);
          return;
        }
        await saveBlogger(draftFromValues(values, null), 0);
      } else if (blogger) {
        await saveBlogger(draftFromValues(values, blogger), blogger.revision);
      }
      message.success('保存成功');
      navigate('/bloggers');
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === 'CONFLICT') {
        setConflict(true);
      } else {
        message.error(err instanceof Error ? err.message : '保存失败');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarPick = (fileId: string) => {
    form.setFieldsValue({ avatarPath: fileId });
    setPickerOpen(false);
    message.success('已填入头像路径');
  };

  const toggleStatus = async (next: 'published' | 'offline') => {
    if (!blogger) return;
    try {
      await setBloggerStatus(blogger.id, next, blogger.revision);
      message.success(next === 'published' ? '已发布' : '已下线');
      void load();
    } catch (err) {
      if ((err as { code?: string }).code === 'CONFLICT') setConflict(true);
      else message.error(err instanceof Error ? err.message : '操作失败');
    }
  };

  const onDelete = () => {
    if (!blogger) return;
    Modal.confirm({
      title: '删除博主',
      content: `确定删除博主「${blogger.name}」吗？删除后不可恢复；若博主存在探店视频将无法删除。`,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        try {
          await deleteBlogger(blogger.id, blogger.revision);
          message.success('博主已删除');
          navigate('/bloggers');
        } catch (err) {
          if ((err as { code?: string }).code === 'CONFLICT') setConflict(true);
          else message.error(err instanceof Error ? err.message : '删除失败');
        }
      }
    });
  };

  if (error) {
    return (
      <div className="admin-page">
        <PageHeader
          title={isNew ? '新建博主' : '编辑博主'}
          extra={<Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/bloggers')}>返回列表</Button>}
        />
        <ErrorState message={error} onRetry={() => void load()} />
      </div>
    );
  }

  return (
    <div className="admin-page">
      <PageHeader
        title={isNew ? '新建博主' : `编辑博主：${blogger?.name ?? '...'}`}
        extra={
          <Space>
            <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/bloggers')}>取消</Button>
            <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={() => void onSave()}>
              保存
            </Button>
          </Space>
        }
      />
      {loading ? (
        <Card><Skeleton active paragraph={{ rows: 8 }} /></Card>
      ) : (
        <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
          <Card style={{ flex: 1, maxWidth: 720 }} styles={{ body: { padding: 24 } }}>
            <Form form={form} layout="vertical" requiredMark={false} disabled={saving}>
              <Form.Item
                label="昵称"
                name="name"
                rules={[{ required: true, message: '请输入昵称' }]}
              >
                <Input placeholder="博主昵称" maxLength={120} />
              </Form.Item>
              <Form.Item
                label="平台账号（B站UID）"
                name="platformAccountId"
                rules={[
                  { required: true, message: '请输入B站UID' },
                  { pattern: /^\d+$/, message: 'UID必须为数字' }
                ]}
              >
                <Input placeholder="如 618530" maxLength={32} />
              </Form.Item>
              <Form.Item
                label="主页链接"
                name="platformUrl"
                rules={[{ pattern: /^https?:\/\//, message: '需以 http(s):// 开头' }]}
              >
                <Input placeholder="https://space.bilibili.com/{UID}" maxLength={500} />
              </Form.Item>
<div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <Form.Item
                  label="头像路径"
                  name="avatarPath"
                  rules={[{ required: true, message: '请选择或填写头像路径' }]}
                  style={{ flex: 1 }}
                >
                  <Input placeholder="云存储路径或 cloud:// 文件ID" maxLength={500} />
                </Form.Item>
                <Button icon={<CloudUploadOutlined />} onClick={() => setPickerOpen(true)} style={{ marginTop: 30 }}>
                  从云存储选择
                </Button>
              </div>
              <Form.Item label="粉丝数" name="followerCount">
                <InputNumber min={0} style={{ width: 240 }} placeholder="0" />
              </Form.Item>
              <Form.Item
                label="关联门店"
                name="storeIds"
                extra="该博主探店的门店，可多选，保存后门店侧也会同步展示该博主"
              >
                <Select
                  mode="multiple"
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  placeholder="选择门店"
                  maxTagCount="responsive"
                  options={storeOptions.map((o) => ({ value: o.id, label: o.name }))}
                />
              </Form.Item>
              <Form.Item label="简介" name="bio">
                <Input.TextArea rows={4} placeholder="博主简介" maxLength={500} showCount />
              </Form.Item>
            </Form>
          </Card>

          {!isNew && blogger ? (
            <Card title="状态" style={{ width: 280 }} styles={{ body: { padding: 20 } }}>
              <div style={{ marginBottom: 16 }}>
                <StatusBadge status={blogger.status} />
              </div>
              <Space direction="vertical" style={{ width: '100%' }}>
                {blogger.status !== 'published' ? (
                  <Button block onClick={() => void toggleStatus('published')}>发布</Button>
                ) : null}
                {blogger.status !== 'offline' ? (
                  <Button block onClick={() => void toggleStatus('offline')}>下线</Button>
                ) : null}
                <Button block danger onClick={onDelete}>删除博主</Button>
              </Space>
              <Descriptions
                column={1}
                size="small"
                style={{ marginTop: 20 }}
                items={[
                  { key: 'created', label: '创建时间', children: new Date(blogger.createdAt).toLocaleString('zh-CN') },
                  { key: 'updated', label: '更新时间', children: new Date(blogger.updatedAt).toLocaleString('zh-CN') },
                  { key: 'revision', label: '版本', children: <Tag>{blogger.revision}</Tag> }
                ]}
              />
            </Card>
          ) : null}
        </div>
      )}

      <Modal
        open={conflict}
        title="内容已被他人修改"
        okText="重新加载"
        cancelText="稍后再说"
        onCancel={() => setConflict(false)}
        onOk={() => {
          setConflict(false);
          void load();
        }}
      >
        <Alert type="warning" showIcon message="该内容在别处被编辑过，重新加载后可继续修改。" />
      </Modal>

      <CloudImagePicker
        open={pickerOpen}
        directory="bloggers"
        title="从云存储选择头像"
        onCancel={() => setPickerOpen(false)}
        onSelect={handleAvatarPick}
      />
    </div>
  );
}

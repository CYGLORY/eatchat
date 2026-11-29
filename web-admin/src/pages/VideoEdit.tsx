import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Alert,
  Button,
  Card,
  DatePicker,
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
import {
  ArrowLeftOutlined,
  CloudUploadOutlined,
  SaveOutlined
} from '@ant-design/icons';
import dayjs from 'dayjs';
import PageHeader from '../components/PageHeader';
import ErrorState from '../components/ErrorState';
import StatusBadge from '../components/StatusBadge';
import CloudImagePicker from '../components/CloudImagePicker';
import {
  deleteVideo,
  getBlogger,
  getVideo,
  listStores,
  listBloggers,
  saveVideo,
  setVideoStatus
} from '../services/api';
import type { VisitVideo, VisitVideoDraft } from '../models/visit-video';

interface FormValues {
  bvid: string;
  title?: string;
  viewCount?: number;
  publishedAt?: dayjs.Dayjs;
  coverPath?: string;
  bloggerId?: string;
  storeIds?: string[];
}

/** 探店视频编辑/新建：博主 + 多门店联动绑定 + 封面 + 状态面板（page-prompts §7） */
export default function VideoEdit() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === 'new' || !id;
  const navigate = useNavigate();
  const [form] = Form.useForm<FormValues>();
  const [video, setVideo] = useState<VisitVideo | null>(null);
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [bloggerOptions, setBloggerOptions] = useState<{ value: string; label: string }[]>([]);
  const [storeOptions, setStoreOptions] = useState<{ value: string; label: string }[]>([]);
  const bloggerIdValue = Form.useWatch('bloggerId', form);

  /** 加载全部博主作为候选 */
  const loadBloggerOptions = useCallback(async () => {
    try {
      const items: { value: string; label: string }[] = [];
      for (let page = 1; page <= 8; page += 1) {
        const result = await listBloggers({ page, pageSize: 50 });
        items.push(...result.items.map((b) => ({ value: b.id, label: b.name })));
        if (!result.hasMore) break;
      }
      setBloggerOptions(items);
    } catch {
      // 博主候选加载失败不阻塞表单
    }
  }, []);

  useEffect(() => {
    void loadBloggerOptions();
  }, [loadBloggerOptions]);

  /** 门店候选 = 所选博主已绑定的门店（云函数要求视频门店必须是博主绑定门店的子集） */
  useEffect(() => {
    if (!bloggerIdValue) {
      setStoreOptions([]);
      form.setFieldsValue({ storeIds: [] });
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const blogger = await getBlogger(bloggerIdValue);
        const summaries: { value: string; label: string }[] = [];
        for (let page = 1; page <= 8; page += 1) {
          const result = await listStores({ page, pageSize: 50 });
          summaries.push(...result.items.map((s) => ({ value: s.id, label: s.name })));
          if (!result.hasMore) break;
        }
        const byId = new Map(summaries.map((s) => [s.value, s.label]));
        const bound = (blogger.storeIds ?? []).map((storeId) => ({
          value: storeId,
          label: byId.get(storeId) ?? storeId
        }));
        if (!cancelled) setStoreOptions(bound);
      } catch {
        if (!cancelled) setStoreOptions([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bloggerIdValue, form]);

  const load = useCallback(async () => {
    if (isNew) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getVideo(id as string);
      setVideo(data);
      form.setFieldsValue({
        bvid: data.bvid,
        title: data.title,
        viewCount: data.viewCount,
        publishedAt: data.publishedAt ? dayjs(data.publishedAt) : undefined,
        coverPath: data.coverPath,
        bloggerId: data.bloggerId,
        storeIds: data.storeIds
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [id, isNew, form]);

  useEffect(() => {
    void load();
  }, [load]);

  const draftFromValues = useMemo(
    () => (values: FormValues): VisitVideoDraft => {
      const hasTitle = Boolean(values.title?.trim());
      return {
        bvid: values.bvid.trim(),
        coverPath: values.coverPath?.trim() ?? '',
        ...(hasTitle
          ? {
              title: values.title?.trim() ?? '',
              viewCount: values.viewCount ?? 0,
              publishedAt: values.publishedAt ? values.publishedAt.valueOf() : Date.now()
            }
          : {}),
        bloggerId: values.bloggerId ?? '',
        storeIds: (values.storeIds ?? []).filter(Boolean)
      };
    },
    []
  );

  const onSave = async () => {
    const values = await form.validateFields();
    setSaving(true);
    try {
      await saveVideo(draftFromValues(values), video?.revision ?? 0);
      message.success('保存成功');
      navigate('/videos');
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === 'CONFLICT') setConflict(true);
      else message.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleCoverPick = (fileId: string) => {
    form.setFieldsValue({ coverPath: fileId });
    setPickerOpen(false);
    message.success('已填入封面路径');
  };

  const toggleStatus = async (next: 'published' | 'offline') => {
    if (!video) return;
    try {
      await setVideoStatus(video.id, next, video.revision);
      message.success(next === 'published' ? '已发布' : '已下线');
      void load();
    } catch (err) {
      if ((err as { code?: string }).code === 'CONFLICT') setConflict(true);
      else message.error(err instanceof Error ? err.message : '操作失败');
    }
  };

  const onDelete = () => {
    if (!video) return;
    Modal.confirm({
      title: '删除探店视频',
      content: `确定删除视频「${video.bvid}」吗？删除后不可恢复。`,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        try {
          await deleteVideo(video.id, video.revision);
          message.success('视频已删除');
          navigate('/videos');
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
          title={isNew ? '新建视频' : '编辑视频'}
          extra={<Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/videos')}>返回列表</Button>}
        />
        <ErrorState message={error} onRetry={() => void load()} />
      </div>
    );
  }

  return (
    <div className="admin-page">
      <PageHeader
        title={isNew ? '新建探店视频' : `编辑探店视频：${video?.bvid ?? '...'}`}
        extra={
          <Space>
            <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/videos')}>取消</Button>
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
                label="B 站 BV 号"
                name="bvid"
                rules={[
                  { required: true, message: '请输入BV号' },
                  { pattern: /^BV[0-9A-Za-z]{10}$/, message: 'BV号格式不正确，如 BV1xx411c7mD' }
                ]}
              >
                <Input placeholder="如 BV1xx411c7mD" maxLength={32} />
              </Form.Item>
              <Form.Item label="标题" name="title" extra="留空则不展示标题/播放量/发布时间">
                <Input placeholder="视频标题（选填）" maxLength={200} />
              </Form.Item>
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <Form.Item
                  label="封面路径"
                  name="coverPath"
                  rules={[{ required: true, message: '请选择或填写封面路径' }]}
                  style={{ flex: 1 }}
                >
                  <Input placeholder="云存储路径或 cloud:// 文件ID" maxLength={500} />
                </Form.Item>
                <Button icon={<CloudUploadOutlined />} onClick={() => setPickerOpen(true)} style={{ marginTop: 30 }}>
                  从云存储选择
                </Button>
              </div>
              <Form.Item label="博主" name="bloggerId" rules={[{ required: true, message: '请选择博主' }]}>
                <Select
                  showSearch
                  optionFilterProp="label"
                  placeholder="选择博主"
                  options={bloggerOptions}
                />
              </Form.Item>
              <Form.Item
                label="关联门店"
                name="storeIds"
                rules={[{ required: true, message: '请至少关联一家门店' }]}
                extra="仅可选该博主已绑定的门店，可多选"
              >
                <Select
                  mode="multiple"
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  placeholder="选择该博主探店的门店"
                  maxTagCount="responsive"
                  options={storeOptions}
                />
              </Form.Item>
              <div style={{ display: 'flex', gap: 16 }}>
                <Form.Item label="播放量" name="viewCount">
                  <InputNumber min={0} style={{ width: 180 }} placeholder="0" />
                </Form.Item>
                <Form.Item label="发布时间" name="publishedAt">
                  <DatePicker showTime placeholder="选择发布时间" style={{ width: 220 }} />
                </Form.Item>
              </div>
            </Form>
          </Card>

          {!isNew && video ? (
            <Card title="状态" style={{ width: 280 }} styles={{ body: { padding: 20 } }}>
              <div style={{ marginBottom: 16 }}>
                <StatusBadge status={video.status} />
              </div>
              <Space direction="vertical" style={{ width: '100%' }}>
                {video.status !== 'published' ? (
                  <Button block onClick={() => void toggleStatus('published')}>发布</Button>
                ) : null}
                {video.status !== 'offline' ? (
                  <Button block onClick={() => void toggleStatus('offline')}>下线</Button>
                ) : null}
                <Button block danger onClick={onDelete}>删除视频</Button>
              </Space>
              <Descriptions
                column={1}
                size="small"
                style={{ marginTop: 20 }}
                items={[
                  { key: 'url', label: '视频地址', children: <a href={video.sourceUrl} target="_blank" rel="noreferrer">打开 B 站</a> },
                  { key: 'created', label: '创建时间', children: new Date(video.createdAt).toLocaleString('zh-CN') },
                  { key: 'updated', label: '更新时间', children: new Date(video.updatedAt).toLocaleString('zh-CN') },
                  { key: 'revision', label: '版本', children: <Tag>{video.revision}</Tag> }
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
        directory="videos"
        title="从云存储选择封面"
        onCancel={() => setPickerOpen(false)}
        onSelect={handleCoverPick}
      />
    </div>
  );
}
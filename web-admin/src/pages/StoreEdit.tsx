import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Form,
  message,
  Modal,
  Skeleton,
  Space,
  Tag
} from 'antd';
import { ArrowLeftOutlined, SaveOutlined } from '@ant-design/icons';
import PageHeader from '../components/PageHeader';
import ErrorState from '../components/ErrorState';
import StatusBadge from '../components/StatusBadge';
import CloudImagePicker from '../components/CloudImagePicker';
import StoreFormFields from './StoreFormFields';
import type { StoreFormValues } from './StoreFormFields';
import { geocodeAddress, deleteStore, getStore, resolveImport, saveStore, setStoreStatus } from '../services/api';
import type { Store, StoreDraft } from '../models/store';

/** 门店编辑/新建：主表单 + 状态面板 + 地址转坐标（page-prompts §7） */
export default function StoreEdit() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === 'new' || !id;
  const navigate = useNavigate();
  const [form] = Form.useForm<StoreFormValues>();
  const [store, setStore] = useState<Store | null>(null);
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);

  const load = useCallback(async () => {
    if (isNew) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getStore(id as string);
      setStore(data);
      form.setFieldsValue({
        name: data.name,
        category: data.category,
        cityName: data.cityName,
        address: data.address,
        imagePath: data.imagePath,
        latitude: data.latitude,
        longitude: data.longitude,
        averagePriceCents: data.averagePriceCents,
        tags: data.tags,
        poiTags: data.poiTags ?? [],
        businessHours: data.businessHours,
        isLocalSpecialty: data.isLocalSpecialty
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

  const draftFromValues = (values: StoreFormValues, existing: Store | null): StoreDraft => ({
    id: existing?.id,
    name: values.name.trim(),
    category: values.category || '未分类',
    averagePriceCents: values.averagePriceCents ?? null,
    cityName: values.cityName,
    address: values.address ?? '',
    latitude: values.latitude ?? null,
    longitude: values.longitude ?? null,
    dataSource: existing?.dataSource ?? 'manual-web',
    imagePath: values.imagePath?.trim() ?? '',
    bloggerIds: existing?.bloggerIds ?? [],
    tags: values.tags ?? [],
    poiTags: values.poiTags ?? [],
    isLocalSpecialty: values.isLocalSpecialty ?? false,
    businessHours: values.businessHours || undefined
  });

  const onSave = async () => {
    const values = await form.validateFields();
    setSaving(true);
    try {
      if (isNew) {
        const pre = await resolveImport('store', [
          { rowIndex: 0, name: values.name.trim(), cityName: values.cityName }
        ]);
        const hit = pre.results.find((r) => r.exists);
        if (hit) {
          message.warning('该城市下已存在同名门店');
          setSaving(false);
          return;
        }
        await saveStore(draftFromValues(values, null), 0);
      } else if (store) {
        await saveStore(draftFromValues(values, store), store.revision);
      }
      message.success('保存成功');
      navigate('/stores');
    } catch (err) {
      if ((err as { code?: string }).code === 'CONFLICT') {
        setConflict(true);
      } else {
        message.error(err instanceof Error ? err.message : '保存失败');
      }
    } finally {
      setSaving(false);
    }
  };

  const onGeocode = async () => {
    const address = form.getFieldValue('address') as string | undefined;
    const city = form.getFieldValue('cityName') as string | undefined;
    if (!address?.trim() || !city?.trim()) {
      message.warning('请先填写地址与城市');
      return;
    }
    setGeocoding(true);
    try {
      const candidates = await geocodeAddress(address.trim(), city.trim());
      const hit = candidates[0];
      if (!hit) {
        message.warning('地址未匹配，可手动填写经纬度');
        return;
      }
      form.setFieldsValue({ latitude: hit.latitude, longitude: hit.longitude });
      message.success('坐标已回填');
    } catch {
      message.warning('地址未匹配，可手动填写经纬度');
    } finally {
      setGeocoding(false);
    }
  };

  const handleCoverPick = (fileId: string) => {
    form.setFieldsValue({ imagePath: fileId });
    setPickerOpen(false);
    message.success('已填入门店图片路径');
  };

  const toggleStatus = async (next: 'published' | 'offline') => {
    if (!store) return;
    try {
      await setStoreStatus(store.id, next, store.revision);
      message.success(next === 'published' ? '已发布' : '已下线');
      void load();
    } catch (err) {
      if ((err as { code?: string }).code === 'CONFLICT') setConflict(true);
      else message.error(err instanceof Error ? err.message : '操作失败');
    }
  };

  const onDelete = () => {
    if (!store) return;
    Modal.confirm({
      title: '删除门店',
      content: `确定删除门店「${store.name}」吗？删除后不可恢复；若门店被探店视频引用将无法删除。`,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        try {
          await deleteStore(store.id, store.revision);
          message.success('门店已删除');
          navigate('/stores');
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
          title={isNew ? '新建门店' : '编辑门店'}
          extra={<Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/stores')}>返回列表</Button>}
        />
        <ErrorState message={error} onRetry={() => void load()} />
      </div>
    );
  }

  return (
    <div className="admin-page">
      <PageHeader
        title={isNew ? '新建门店' : `编辑门店：${store?.name ?? '...'}`}
        extra={
          <Space>
            <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/stores')}>取消</Button>
            <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={() => void onSave()}>
              保存
            </Button>
          </Space>
        }
      />
      {loading ? (
        <Card><Skeleton active paragraph={{ rows: 10 }} /></Card>
      ) : (
        <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
          <Card style={{ flex: 1, maxWidth: 720 }} styles={{ body: { padding: 24 } }}>
            <StoreFormFields
              form={form}
              disabled={saving}
              geocoding={geocoding}
              onGeocode={() => void onGeocode()}
              onOpenPicker={() => setPickerOpen(true)}
            />
          </Card>

          {!isNew && store ? (
            <Card title="状态" style={{ width: 280 }} styles={{ body: { padding: 20 } }}>
              <div style={{ marginBottom: 16 }}>
                <StatusBadge status={store.status} />
              </div>
              <Space direction="vertical" style={{ width: '100%' }}>
                {store.status !== 'published' ? (
                  <Button block onClick={() => void toggleStatus('published')}>发布</Button>
                ) : null}
                {store.status !== 'offline' ? (
                  <Button block onClick={() => void toggleStatus('offline')}>下线</Button>
                ) : null}
                <Button block danger onClick={onDelete}>删除门店</Button>
              </Space>
              <Descriptions
                column={1}
                size="small"
                style={{ marginTop: 20 }}
                items={[
                  { key: 'created', label: '创建时间', children: new Date(store.createdAt).toLocaleString('zh-CN') },
                  { key: 'updated', label: '更新时间', children: new Date(store.updatedAt).toLocaleString('zh-CN') },
                  { key: 'revision', label: '版本', children: <Tag>{store.revision}</Tag> }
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
        title="从云存储选择门店图片"
        onCancel={() => setPickerOpen(false)}
        onSelect={handleCoverPick}
      />
    </div>
  );
}

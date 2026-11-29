import { useCallback, useEffect, useState } from 'react';
import { Button, Card, Empty, message, Popconfirm, Select, Space, Spin, Tag, Tooltip } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import PageHeader from '../components/PageHeader';
import ErrorState from '../components/ErrorState';
import { deleteCloudImage, findImageReferences, listCloudImages } from '../services/api';
import type { CloudImageDirectory, ImageReferenceMap, ImageReferences } from '../models/api';
import { resolveCloudFileUrls } from '../services/cloud-storage';

interface DisplayItem {
  fileId: string;
  url: string | null;
  references: ImageReferences;
}

function fileNameOf(fileId: string): string {
  const parts = fileId.split('/');
  return parts[parts.length - 1] || fileId;
}

/** 引用小标签：单行省略，悬浮气泡展示完整内容 */
const REF_TAG_STYLE = {
  maxWidth: '100%',
  marginInlineEnd: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap'
} as const;

function shortLabel(prefix: string, first: string, count: number, unit: string): string {
  if (count === 1) return `${prefix}${first}引用`;
  return `${prefix}${first}共${count}${unit}引用`;
}

/** 图片管理：浏览云端 bloggers/videos/stores 文件夹里的实际图片，并展示被博主 / 视频 / 门店引用情况，支持删除 */
export default function ImageManage() {
  const [items, setItems] = useState<DisplayItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [directory, setDirectory] = useState<CloudImageDirectory>('bloggers');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const fileIds = await listCloudImages(directory);
      const urls = await resolveCloudFileUrls(fileIds);
      let referenceMap: ImageReferenceMap = {};
      try {
        if (fileIds.length > 0) {
          referenceMap = await findImageReferences(fileIds);
        }
      } catch {
        referenceMap = {};
      }
      const display: DisplayItem[] = fileIds.map((fileId) => ({
        fileId,
        url: urls[fileId] ?? null,
        references: referenceMap[fileId] ?? { bloggers: [], videos: [], stores: [] }
      }));
      setItems(display);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [directory]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleDelete = async (item: DisplayItem) => {
    try {
      await deleteCloudImage(item.fileId);
      message.success('已删除');
      void load();
    } catch (err) {
      message.error(`删除失败：${err instanceof Error ? err.message : '未知错误'}`);
    }
  };

  if (error && items.length === 0) {
    return (
      <div className="admin-page">
        <PageHeader title="图片管理" />
        <ErrorState message={error} onRetry={() => void load()} />
      </div>
    );
  }

  return (
    <div className="admin-page">
      <PageHeader
        title="图片管理"
        subtitle="浏览云端 bloggers / videos / stores 文件夹图片，展示被博主 / 视频 / 门店引用情况，支持删除"
        extra={
          <Button icon={<ReloadOutlined />} onClick={() => void load()}>刷新</Button>
        }
      />

      <Card style={{ marginBottom: 16 }} styles={{ body: { padding: 16 } }}>
        <Space wrap size={12}>
          <Select
            placeholder="目录"
            style={{ width: 160 }}
            value={directory}
            onChange={(v) => { setDirectory(v); }}
            options={[
              { value: 'bloggers', label: '博主' },
              { value: 'stores', label: '门店' },
              { value: 'videos', label: '视频' }
            ]}
          />
        </Space>
      </Card>

      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '48px 0' }}>
          <Spin tip="正在加载图片..." />
        </div>
      ) : items.length === 0 ? (
        <Card>
          <Empty description="该文件夹暂无图片" style={{ margin: '32px 0' }} />
        </Card>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
            gap: 16
          }}
        >
          {items.map((item) => {
            const refs = item.references;
            const refCount = refs.bloggers.length + refs.videos.length + refs.stores.length;
            const bloggerNames = refs.bloggers.map((b) => b.name);
            const videoTitles = refs.videos.map((v) => v.title || v.bvid);
            const storeNames = refs.stores.map((s) => s.name);
            return (
              <Card
                key={item.fileId}
                size="small"
                actions={[
                  <Popconfirm
                    key="delete"
                    title="确定删除该云端图片？"
                    description="此操作不可恢复，且会断开相关引用"
                    okText="删除"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => void handleDelete(item)}
                  >
                    <a>删除</a>
                  </Popconfirm>
                ]}
                cover={
                  item.url ? (
                    <img
                      src={item.url}
                      alt={fileNameOf(item.fileId)}
                      style={{ height: 150, objectFit: 'cover', background: 'var(--color-surface-hover)' }}
                    />
                  ) : (
                    <div style={{ height: 150, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--color-surface-hover)', color: 'var(--color-muted)' }}>
                      无预览
                    </div>
                  )
                }
              >
                <Card.Meta
                  title={<span style={{ fontSize: 13 }}>{fileNameOf(item.fileId)}</span>}
                  description={
                    <Space direction="vertical" size={4} style={{ width: '100%' }}>
                      {refCount === 0 ? (
                        <Tag>未被引用</Tag>
                      ) : (
                        <>
                          {refs.bloggers.length > 0 && (
                            <Tooltip title={shortLabel('被博主 ', bloggerNames.join('、'), bloggerNames.length, '位博主 ')}>
                              <Tag color="geekblue" style={REF_TAG_STYLE}>
                                {shortLabel('被博主 ', refs.bloggers[0].name, bloggerNames.length, '位博主')}
                              </Tag>
                            </Tooltip>
                          )}
                          {refs.videos.length > 0 && (
                            <Tooltip title={shortLabel('被视频 ', videoTitles.join('、'), videoTitles.length, '个视频 ')}>
                              <Tag color="purple" style={REF_TAG_STYLE}>
                                {shortLabel('被视频 ', videoTitles[0], videoTitles.length, '个视频')}
                              </Tag>
                            </Tooltip>
                          )}
                          {refs.stores.length > 0 && (
                            <Tooltip title={shortLabel('被门店 ', storeNames.join('、'), storeNames.length, '家门店 ')}>
                              <Tag color="green" style={REF_TAG_STYLE}>
                                {shortLabel('被门店 ', storeNames[0], storeNames.length, '家门店')}
                              </Tag>
                            </Tooltip>
                          )}
                        </>
                      )}
                    </Space>
                  }
                />
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

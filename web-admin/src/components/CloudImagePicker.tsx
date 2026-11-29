import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Empty, Modal, Spin } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import type { CloudImageDirectory } from '../models/api';
import { listCloudImages } from '../services/api';
import { resolveCloudFileUrls } from '../services/cloud-storage';

interface CloudImagePickerProps {
  open: boolean;
  directory: CloudImageDirectory;
  title: string;
  onCancel: () => void;
  onSelect: (fileId: string) => void;
}

interface Candidate {
  fileId: string;
  url: string;
}

const MAX_CANDIDATES = 60;

/** 云存储图片选择器：Modal + 缩略图网格，点选后回填 cloud:// 文件ID（对齐小程序 handleOpenAvatarPicker/handleCoverPick） */
export default function CloudImagePicker({ open, directory, title, onCancel, onSelect }: CloudImagePickerProps) {
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!open) return;
    setLoading(true);
    setError(null);
    try {
      const fileIds = await listCloudImages(directory);
      const page = fileIds.slice(0, MAX_CANDIDATES);
      const urls = await resolveCloudFileUrls(page);
      const items = page
        .filter((fileId) => urls[fileId])
        .map((fileId) => ({ fileId, url: urls[fileId] }));
      setCandidates(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : '云存储图片加载失败');
      setCandidates([]);
    } finally {
      setLoading(false);
    }
  }, [open, directory]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  return (
    <Modal
      open={open}
      title={title}
      onCancel={onCancel}
      footer={null}
      width={720}
      styles={{ body: { paddingTop: 8 } }}
    >
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '48px 0' }}>
          <Spin tip="正在加载云存储图片..." />
        </div>
      ) : error ? (
        <Alert
          type="error"
          showIcon
          message={error}
          action={<Button size="small" icon={<ReloadOutlined />} onClick={() => void load()}>重试</Button>}
        />
      ) : candidates.length === 0 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={`云存储 ${directory} 目录暂无图片`}
          style={{ margin: '32px 0' }}
        />
      ) : (
        <>
          <div
            role="listbox"
            aria-label="候选图片"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))',
              gap: 8,
              maxHeight: 420,
              overflowY: 'auto',
              padding: 4
            }}
          >
            {candidates.map((c) => (
              <button
                type="button"
                key={c.fileId}
                role="option"
                aria-label="选择此图片"
                title={c.fileId}
                className="cloud-image-tile"
                onClick={() => onSelect(c.fileId)}
                style={{
                  position: 'relative',
                  aspectRatio: '1 / 1',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-sm)',
                  overflow: 'hidden',
                  cursor: 'pointer',
                  padding: 0,
                  background: 'var(--color-surface-hover)',
                  transition: 'border-color var(--motion-base) ease, box-shadow var(--motion-base) ease'
                }}
              >
                <img
                  src={c.url}
                  alt={c.fileId}
                  loading="lazy"
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
              </button>
            ))}
          </div>
          <div style={{ marginTop: 12, fontSize: 13, color: 'var(--color-muted)', textAlign: 'right' }}>
            共 {candidates.length} 张，点击图片即可选用
          </div>
        </>
      )}
    </Modal>
  );
}

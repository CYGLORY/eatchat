import { useCallback, useEffect, useRef, useState } from 'react';
import { Avatar, Button, Descriptions, Modal, Spin, Tag, Typography, message } from 'antd';
import {
  createOperationId,
  fetchBilibiliProxy,
  findBloggerByPlatformAccountId,
  listCloudImages,
  saveBlogger,
  uploadImageProxy,
  getProxyUrl
} from '../../services/api';
import type { BilibiliFetchResult } from '../../models/api';
import type { BloggerDraft } from '../../models/blogger';

interface Props {
  uids: string[];
  onClose: () => void;
  onDone: (summary: { created: number; skipped: number; failed: number }) => void;
}

type Status = 'created' | 'skipped' | 'failed';

/** 生成代理后的头像预览地址（解决 B站 防盗链） */
function getProxyAvatarUrl(avatarUrl: string): string {
  const base = getProxyUrl().replace(/\/+$/, '');
  return `${base}/fetch-image?url=${encodeURIComponent(avatarUrl)}`;
}

/** 批量导入博主：逐个 UID 拉取 B站 资料（UID/昵称/粉丝数/头像/主页），弹窗预览，确认后压缩上传头像并返回 cloud://，点「下一页」依次导入（已存在自动跳过） */
export default function BloggerCaptureModal({ uids, onClose, onDone }: Props) {
  const [index, setIndex] = useState(0);
  const [data, setData] = useState<BilibiliFetchResult | null>(null);
  const [exists, setExists] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const countsRef = useRef({ created: 0, skipped: 0, failed: 0 });
  const processedRef = useRef<Record<number, Status>>({});
  const cloudFilesRef = useRef<string[]>([]);
  const [, setCounts] = useState({ created: 0, skipped: 0, failed: 0 });

  /** 首次加载时拉取云端 bloggers 目录文件列表，用于去重头像上传 */
  useEffect(() => {
    void (async () => {
      try {
        cloudFilesRef.current = await listCloudImages('bloggers');
      } catch {
        cloudFilesRef.current = [];
      }
    })();
  }, []);

  const load = useCallback(
    async (i: number) => {
      const uid = uids[i];
      setData(null);
      setExists(false);
      setError(null);
      setLoading(true);
      try {
        let fetched: BilibiliFetchResult;
        try {
          fetched = await fetchBilibiliProxy({ uid });
        } catch (e) {
          throw new Error(
            `本地 B站 代理不可用：${e instanceof Error ? e.message : '未知错误'}（请确认本地 Python 代理已启动）`
          );
        }
        const existing = await findBloggerByPlatformAccountId(uid);
        setData(fetched);
        setExists(!!existing);
      } catch (e) {
        setError(e instanceof Error ? e.message : '拉取失败');
      } finally {
        setLoading(false);
      }
    },
    [uids]
  );

  useEffect(() => {
    void load(0);
  }, [load]);

  const advance = useCallback(
    (nextIndex: number) => {
      if (nextIndex >= uids.length) {
        onDone({ ...countsRef.current });
        return;
      }
      setIndex(nextIndex);
      void load(nextIndex);
    },
    [uids.length, load, onDone]
  );

  const handleNext = useCallback(async () => {
    const uid = uids[index];
    const already = processedRef.current[index];
    if (data && !exists && already !== 'created') {
      setSaving(true);
      try {
        // 约定头像文件名：blogger-bilibili-<uid>.jpg
        const avatarFileName = `blogger-bilibili-${uid}.jpg`;
        // 检查云端是否已有同名文件（通过前缀匹配 cloud://bloggers/xxx 文件名）
        const cloudKey = `bloggers/${avatarFileName}`;
        const alreadyInCloud = cloudFilesRef.current.some((f) => f.endsWith(`/${avatarFileName}`));
        let avatarPath = '';
        if (!alreadyInCloud && data.avatarUrl) {
          try {
            avatarPath = await uploadImageProxy('bloggers', data.avatarUrl, avatarFileName);
            // 上传成功后刷新云文件缓存
            cloudFilesRef.current = await listCloudImages('bloggers');
          } catch {
            avatarPath = '';
          }
        } else if (alreadyInCloud) {
          avatarPath = `cloud://${cloudKey}`;
        }

        const draft: BloggerDraft = {
          name: data.name,
          bio: '',
          avatarPath,
          platform: 'bilibili',
          platformAccountId: data.uid || uid,
          platformUrl: data.platformUrl || `https://space.bilibili.com/${uid}`,
          followerCount: data.followerCount,
          followerCountUpdatedAt: Date.now(),
          regions: [],
          storeIds: [],
          dataSource: 'import-bilibili-batch'
        };
        await saveBlogger(draft, 0, createOperationId('save-blogger'));
        processedRef.current[index] = 'created';
        countsRef.current = { ...countsRef.current, created: countsRef.current.created + 1 };
      } catch (e) {
        processedRef.current[index] = 'failed';
        countsRef.current = { ...countsRef.current, failed: countsRef.current.failed + 1 };
        message.error(`保存失败：${e instanceof Error ? e.message : '未知错误'}`);
      } finally {
        setSaving(false);
      }
    } else if (exists && already !== 'skipped') {
      processedRef.current[index] = 'skipped';
      countsRef.current = { ...countsRef.current, skipped: countsRef.current.skipped + 1 };
    } else if (error && already !== 'failed') {
      processedRef.current[index] = 'failed';
      countsRef.current = { ...countsRef.current, failed: countsRef.current.failed + 1 };
    }
    setCounts({ ...countsRef.current });
    advance(index + 1);
  }, [data, exists, index, uids, error, advance]);

  const handleSkip = useCallback(() => {
    if (processedRef.current[index] !== 'skipped') {
      processedRef.current[index] = 'skipped';
      countsRef.current = { ...countsRef.current, skipped: countsRef.current.skipped + 1 };
      setCounts({ ...countsRef.current });
    }
    advance(index + 1);
  }, [index, advance]);

  const isLast = index + 1 >= uids.length;

  // 头像预览用代理地址（绕过防盗链）
  const avatarPreviewUrl = data?.avatarUrl ? getProxyAvatarUrl(data.avatarUrl) : '';

  // 预计算模态框内容，避免嵌套三元表达式导致 ESLint 解析错误
  const modalContent = loading
    ? (
        <div style={{ textAlign: 'center', padding: 40 }}>
          <Spin size="large" />
          <div style={{ marginTop: 16, color: 'var(--color-muted)' }}>正在从 B站 拉取资料…</div>
        </div>
      )
    : error ? (
        <Typography.Paragraph type="danger">{error}</Typography.Paragraph>
      ) : data ? (
        <div>
          <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: 16 }}>
            <Avatar src={avatarPreviewUrl} size={64} />
            <div>
              <div style={{ fontSize: 18, fontWeight: 600 }}>{data.name}</div>
              <div style={{ color: 'var(--color-muted)' }}>UID: {data.uid || uids[index]}</div>
            </div>
            {exists ? (
              <Tag color="default">已存在，将跳过</Tag>
            ) : (
              <Tag color="success">新增</Tag>
            )}
          </div>
          <Descriptions bordered column={1} size="small">
            <Descriptions.Item label="粉丝数">{data.followerCount}</Descriptions.Item>
            <Descriptions.Item label="主页">
              <a href={data.platformUrl || `https://space.bilibili.com/${uids[index]}`} target="_blank" rel="noreferrer">
                查看主页
              </a>
            </Descriptions.Item>
          </Descriptions>

        </div>
      )
    : null;

  return (
    <Modal
      open
      title={`导入博主（${index + 1}/${uids.length}）`}
      onCancel={onClose}
      footer={[
        <Button
          key="prev"
          disabled={index === 0 || saving}
          onClick={() => {
            const p = index - 1;
            setIndex(p);
            void load(p);
          }}
        >
          上一页
        </Button>,
        <Button key="skip" disabled={saving} onClick={handleSkip}>
          跳过
        </Button>,
        <Button key="next" type="primary" loading={saving} onClick={handleNext}>
          {isLast ? '完成' : '下一页'}
        </Button>
      ]}
    >
      {modalContent}
    </Modal>
  );
}
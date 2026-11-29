import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Alert,
  Button,
  Card,
  Divider,
  Form,
  Image,
  Input,
  InputNumber,
  Select,
  Space,
  Spin,
  Typography,
  message,
  notification
} from 'antd';
import {
  ApiOutlined,
  CloudUploadOutlined,
  DeleteOutlined,
  EnvironmentOutlined,
  PlusOutlined,
  SettingOutlined,
  ThunderboltOutlined
} from '@ant-design/icons';
import {
  fetchBilibiliProxy,
  findBloggerByPlatformAccountId,
  findStoreByNameAndCity,
  geocodeAddress,
  getProxyUrl,
  getVideo,
  saveBlogger,
  saveStore,
  saveVideo,
  setBloggerStatus,
  setProxyUrl,
  setStoreStatus,
  setVideoStatus,
  uploadImageProxy
} from '../services/api';
import type { BilibiliFetchResult } from '../models/api';
import type { Blogger } from '../models/blogger';
import type { Store } from '../models/store';
import { enrichStoreInfo } from '../services/baidu-maps';
import { toRegionPath } from '../services/region-path';
import { PriceYuanInput } from './StoreFormFields';

const { Title, Text } = Typography;

function formatDate(ts?: number): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('zh-CN');
}

/**
 * 从地址中提取城市名，如 "广东省深圳市福田区..." → "深圳市"
 *
 * 注意：返回的是**裸城市名**。写入 cityName 字段前必须经 toRegionPath 转成
 * 「省-市」完整路径，否则编辑页解析不到、会把城市错填进「街道 / 村镇」。
 * 需要直接写入则用下面的 cityFieldFromAddress。
 */
function extractCityName(address: string): string {
  if (!address) return '';
  // 直辖市：北京市、上海市、天津市、重庆市
  const directCity = address.match(/^(北京|上海|天津|重庆)(市)?/);
  if (directCity) return directCity[1] + '市';
  // 省/自治区/自治州/盟/地区 后的地级市
  const m = address.match(/(?:省|自治区|自治州|盟|地区)(.{2,5}?市)/);
  if (m) return m[1];
  // 港澳
  if (address.includes('香港')) return '香港';
  if (address.includes('澳门')) return '澳门';
  return '';
}

/** 从地址得到可直接写入 cityName 字段的「省-市」路径（查不到则回落原值） */
function cityFieldFromAddress(address: string): string {
  return toRegionPath(extractCityName(address));
}

/** 将 B站图片 URL 通过本地代理转发（解决跨域 + 云端风控） */
function proxyImage(url?: string): string | undefined {
  if (!url) return undefined;
  const base = getProxyUrl().replace(/\/+$/, '');
  return `${base}/fetch-image?url=${encodeURIComponent(url)}`;
}

export default function CaptureCreate() {
  const navigate = useNavigate();
  const [form] = Form.useForm();
  const [uid, setUid] = useState('');
  const [bvid, setBvid] = useState('');
  const [fetched, setFetched] = useState<BilibiliFetchResult | null>(null);
  const [fetching, setFetching] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [enrichingIndex, setEnrichingIndex] = useState<number | null>(null);
const [submitting, setSubmitting] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [storeQuick, setStoreQuick] = useState('');
  const [existingBlogger, setExistingBlogger] = useState<Blogger | null>(null);
  const storeAddRef = useRef<((initial?: Record<string, unknown>) => void) | null>(null);
  const [proxyUrl, setProxyUrlState] = useState(getProxyUrl);
  const [showProxy, setShowProxy] = useState(false);

  /** 检查 followerCountUpdatedAt 是否为今天（每日仅更新一次粉丝数） */
  const isFollowerUpdatedToday = (ts?: number) => {
    if (!ts) return false;
    const d = new Date(ts);
    const now = new Date();
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  };

  const avatarPath = Form.useWatch('avatarPath', form);
  const coverPath = Form.useWatch('coverPath', form);

  const handleFetch = async () => {
    const trimmedUid = uid.trim();
    const trimmedBvid = bvid.trim();
    if (!trimmedUid && !trimmedBvid) {
      message.warning('请输入 UID 或 BV号');
      return;
    }
    if (trimmedUid && !/^\d+$/.test(trimmedUid)) {
      message.warning('UID 格式不正确');
      return;
    }
    if (trimmedBvid && !/^BV[0-9A-Za-z]{10}$/.test(trimmedBvid)) {
      message.warning('BV号 格式不正确');
      return;
    }
    setFetching(true);
    try {
      // 仅走本地 Python 代理（bilibili-api-python，本地网络不被风控）；不使用云端 B站 接口
      let data: BilibiliFetchResult;
      try {
        data = await fetchBilibiliProxy({
          uid: trimmedUid || undefined,
          bvid: trimmedBvid || undefined
        });
      } catch (proxyErr) {
        throw new Error(
          `本地 B站 代理不可用：${proxyErr instanceof Error ? proxyErr.message : '未知错误'}（请确认本地 Python 代理已启动，且代理地址正确）`
        );
      }
      setFetched(data);
      // 立即检查博主是否已存在
      try {
        const existing = await findBloggerByPlatformAccountId(data.uid);
        setExistingBlogger(existing);
        if (existing) {
          message.info(`检测到博主「${existing.name}」已存在，将仅更新粉丝数`);
        }
      } catch {
        setExistingBlogger(null);
      }
      const v = data.latestVideo;
      form.setFieldsValue({
        name: data.name,
        platformAccountId: data.uid,
        platformUrl: data.platformUrl,
        followerCount: data.followerCount,
        bvid: v?.bvid ?? trimmedBvid,
        title: v?.title ?? '',
        viewCount: v?.viewCount ?? 0,
        publishedAt: v?.publishedAt ?? undefined,
        avatarPath: undefined,
        coverPath: undefined
      });
      message.success(`已获取「${data.name}」资料`);
    } catch (err) {
      notification.error({
        message: 'B站获取失败',
        description: err instanceof Error ? err.message : '未知错误',
        duration: 8,
        btn: (
          <Button size="small" type="primary" onClick={() => void handleFetch()}>
            重试
          </Button>
        )
      });
    } finally {
      setFetching(false);
    }
  };

  const handleUploadAvatar = async () => {
    if (!fetched?.avatarUrl) {
      message.warning('请先获取博主资料');
      return;
    }
    setUploadingAvatar(true);
    try {
      // 主方案：通过本地代理下载+压缩，再传到云函数上传 COS
      let fileId: string;
      const avatarName = `blogger-bilibili-${fetched.uid}`;
      try {
        fileId = await uploadImageProxy('bloggers', fetched.avatarUrl, avatarName);
      } catch (proxyErr) {
        console.warn('[capture] 代理上传不可用，尝试直接上传:', proxyErr);
        const { uploadImage } = await import('../services/api');
        fileId = await uploadImage('bloggers', fetched.avatarUrl, avatarName);
      }
      form.setFieldsValue({ avatarPath: fileId });
      message.success('头像已压缩并上传到云端');
    } catch (err) {
      notification.error({
        message: '头像上传失败',
        description: err instanceof Error ? err.message : '未知错误',
        duration: 8,
        btn: (
          <Button size="small" type="primary" onClick={() => void handleUploadAvatar()}>
            重试
          </Button>
        )
      });
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleUploadCover = async () => {
    const latestVideo = fetched?.latestVideo;
    const coverUrl = latestVideo?.coverUrl;
    if (!coverUrl || !latestVideo) {
      message.warning('请先获取视频资料');
      return;
    }
    setUploadingCover(true);
    try {
      let fileId: string;
      const coverName = `video-bilibili-${latestVideo.bvid}`;
      try {
        fileId = await uploadImageProxy('videos', coverUrl, coverName);
      } catch (proxyErr) {
        console.warn('[capture] 代理上传不可用，尝试直接上传:', proxyErr);
        const { uploadImage } = await import('../services/api');
        fileId = await uploadImage('videos', coverUrl, coverName);
      }
      form.setFieldsValue({ coverPath: fileId });
      message.success('封面已压缩并上传到云端');
    } catch (err) {
      notification.error({
        message: '封面上传失败',
        description: err instanceof Error ? err.message : '未知错误',
        duration: 8,
        btn: (
          <Button size="small" type="primary" onClick={() => void handleUploadCover()}>
            重试
          </Button>
        )
      });
    } finally {
      setUploadingCover(false);
    }
  };

  const handleGeocodeStore = async (index: number) => {
    const list = (form.getFieldValue('stores') || []) as Array<Record<string, unknown>>;
    const s = list[index];
    const address = s?.address as string | undefined;
    if (!address || !address.trim()) {
      message.warning('请先填写门店地址');
      return;
    }
    // 清洗地址：去掉括号内备注，如 "(东兴影剧院斜对面)"
    const cleanAddress = address.replace(/\([^)]*\)/g, '').trim();
    // 城市识别不依赖坐标解析：优先从地址字符串直接提取（正则），保证总能识别所在城市
    const cityHint = extractCityName(cleanAddress);
    setGeocoding(true);
    try {
      // 先无条件按地址提取并写入城市，避免坐标解析失败时城市为空。
      // cityName 存的是「省-市」完整路径，所以这里必须走 toRegionPath 规范化。
      form.setFieldsValue({
        stores: list.map((it, i) =>
          i === index ? { ...it, cityName: cityFieldFromAddress(cleanAddress) } : it
        )
      });
      const candidates = await geocodeAddress(cleanAddress, cityHint);
      const hit = candidates[0];
      if (!hit) {
        if (cityHint) {
          message.success(`已识别城市「${cityHint}」，坐标解析失败可手动填写`);
        } else {
          message.warning('未解析到坐标，可手动填写');
        }
        return;
      }
      form.setFieldsValue({
        stores: list.map((it, i) =>
          i === index
            ? {
                ...it,
                cityName: cityFieldFromAddress(hit.address) || cityFieldFromAddress(cleanAddress) || cityHint,
                latitude: hit.latitude,
                longitude: hit.longitude
              }
            : it
        )
      });
      message.success(`已解析坐标（gcj02）${cityHint ? ` · 城市「${cityHint}」` : ''}`);
    } catch (err) {
      notification.error({
        message: '地址解析失败',
        description: err instanceof Error ? err.message : '未知错误',
        duration: 8,
        btn: (
          <Button size="small" type="primary" onClick={() => void handleGeocodeStore(index)}>
            重试
          </Button>
        )
      });
    } finally {
      setGeocoding(false);
    }
  };

  const handleEnrichStore = async (index: number) => {
    const list = (form.getFieldValue('stores') || []) as Array<Record<string, unknown>>;
    const s = list[index];
    const name = (s?.name as string | undefined)?.trim();
    const address = (s?.address as string | undefined)?.trim();
    if (!name || !address) {
      message.warning('请先填写门店店名与地址');
      return;
    }
    const cleanAddress = address.replace(/\([^)]*\)/g, '').trim();
    const cityHint =
      (s?.cityName as string | undefined)?.trim() || extractCityName(cleanAddress) || '杭州';
    setEnrichingIndex(index);
    try {
      const enriched = await enrichStoreInfo(name, cleanAddress, cityHint);

      // 完全没命中就不要动表单，避免把地址等信息半覆盖成空
      if (enriched.matchedName === null) {
        message.warning('百度未检索到这家门店，请检查店名与城市，或手动填写', 6);
        return;
      }

      // 坐标只作兜底：权威来源是「地址转坐标」（腾讯，返回 gcj02）。
      // 已有坐标说明那条线填过，不被百度的换算值覆盖。
      const current = list[index];
      const coordinateFallback =
        (current?.latitude == null || current?.longitude == null) && enriched.latitude !== null;
      // POI 分类可手工编辑：只在为空时带入
      const existingPoiTags = current?.poiTags;
      const poiTagsFilled =
        (!Array.isArray(existingPoiTags) || existingPoiTags.length === 0) &&
        enriched.poiTags.length > 0;

      form.setFieldsValue({
        stores: list.map((item, i) =>
          i === index
            ? {
                ...item,
                cityName:
                  cityFieldFromAddress(cleanAddress) ||
                  (item.cityName as string) ||
                  cityFieldFromAddress(cityHint),
                latitude: coordinateFallback ? enriched.latitude : item.latitude,
                longitude: coordinateFallback ? enriched.longitude : item.longitude,
                averagePriceCents: enriched.averagePriceCents ?? item.averagePriceCents ?? null,
                // POI 分类可手工编辑，只在为空时带入，不覆盖人工改过的值
                poiTags: poiTagsFilled ? enriched.poiTags : (item.poiTags ?? []),
                businessHours: enriched.businessHours ?? item.businessHours ?? ''
              }
            : item
        )
      });
      const filled: string[] = [];
      if (enriched.businessHours) filled.push('营业时间');
      if (enriched.averagePriceCents !== null) filled.push('人均消费');
      if (poiTagsFilled) filled.push('POI 分类');
      if (coordinateFallback) filled.push('坐标');

      const matched = `命中：${enriched.matchedName}${
        enriched.matchedAddress ? `（${enriched.matchedAddress}）` : ''
      }`;

      if (!enriched.matchConfident) {
        message.warning(`已补全${filled.length ? `：${filled.join('、')}` : ''}。${matched}，但有多家同名门店难分主次，请核对是否补到了正确的分店`, 8);
      } else if (filled.length) {
        message.success(`已补全：${filled.join('、')}。${matched}`, 5);
      } else {
        message.warning(`${matched}，但该门店没有可补全的信息，请手动填写`, 6);
      }
    } catch (err) {
      notification.error({
        message: '自动补全失败',
        description: err instanceof Error ? err.message : '未知错误',
        duration: 8,
        btn: (
          <Button size="small" type="primary" onClick={() => void handleEnrichStore(index)}>
            重试
          </Button>
        )
      });
    } finally {
      setEnrichingIndex(null);
    }
  };

  const handleStoreQuick = (raw: string) => {
    setStoreQuick(raw);
    const trimmed = raw.trim();
    const idx = trimmed.indexOf(' ');
    if (idx <= 0) return;
    const name = trimmed.slice(0, idx).trim();
    const addr = trimmed.slice(idx + 1).trim();
    if (!name || !addr) return;
    const list = (form.getFieldValue('stores') || []) as Array<Record<string, unknown>>;
    const emptyIdx = list.findIndex((s) => !s?.name && !s?.address);
    if (emptyIdx >= 0) {
      form.setFieldsValue({
        stores: list.map((it, i) => (i === emptyIdx ? { ...it, name, address: addr } : it))
      });
    } else {
      storeAddRef.current?.({ name, address: addr, cityName: '', latitude: null, longitude: null });
    }
    setStoreQuick('');
    message.success(`已拆分：门店名「${name}」、地址「${addr}」`);
    const targetIdx = emptyIdx >= 0 ? emptyIdx : list.length;
    setTimeout(() => void handleGeocodeStore(targetIdx), 0);
  };

  const handleCreate = async () => {
    const values = form.getFieldsValue(true) as Record<string, unknown>;
    if (!values.name) {
      message.warning('请先获取博主资料');
      return;
    }
    const stores = (values.stores as Array<Record<string, unknown>> | undefined) ?? [];
    if (stores.length === 0 || stores.some((s) => !s?.name || !s?.address)) {
      message.warning('请至少填写一个门店的店名与地址');
      return;
    }
    setSubmitting(true);
    const steps: string[] = [];
    try {
      // ── 查重：博主 ──────────────────────────────────────────
      const platformAccountId = String(values.platformAccountId ?? '');
      const existingBlogger = platformAccountId ? await findBloggerByPlatformAccountId(platformAccountId).catch(() => null) : null;
      let blogger;
      if (existingBlogger) {
        // 博主已存在：每日仅更新一次粉丝数
        if (!values.coverPath) {
          message.warning('请先上传封面到云端');
          setSubmitting(false);
          return;
        }
        const alreadyUpdatedToday = isFollowerUpdatedToday(existingBlogger.followerCountUpdatedAt);
        const newFollowerCount = Number(values.followerCount) || 0;
        if (alreadyUpdatedToday) {
          blogger = existingBlogger as unknown as Blogger;
          message.info(`博主「${blogger.name}」已存在，今日已更新过粉丝数，跳过更新`);
        } else {
          blogger = await saveBlogger(
            {
              id: existingBlogger.id,
              name: existingBlogger.name,
              bio: existingBlogger.bio,
              avatarPath: existingBlogger.avatarPath,
              platform: existingBlogger.platform,
              platformAccountId: existingBlogger.platformAccountId,
              platformUrl: existingBlogger.platformUrl,
              followerCount: newFollowerCount,
              followerCountUpdatedAt: Date.now(),
              regions: existingBlogger.regions,
              storeIds: existingBlogger.storeIds,
              dataSource: existingBlogger.dataSource
            },
            existingBlogger.revision
          );
          message.info(`博主「${blogger.name}」已存在，已更新粉丝数为 ${blogger.followerCount}`);
        }
      } else {
        // 新博主：需验证头像与封面
        if (!values.avatarPath || !values.coverPath) {
          message.warning('请先上传头像与封面到云端');
          setSubmitting(false);
          return;
        }
        // 新建也可能遇到 CONFLICT（并发创建同 UID），重试一次
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            blogger = await saveBlogger(
              {
                id: undefined,
                name: String(values.name),
                bio: '',
                avatarPath: String(values.avatarPath),
                platform: 'bilibili',
                platformAccountId,
                platformUrl: String(values.platformUrl ?? ''),
                followerCount: Number(values.followerCount) || 0,
                followerCountUpdatedAt: Date.now(),
                regions: [],
                storeIds: [],
                dataSource: 'bilibili-capture'
              },
              0
            );
            break;
          } catch (err) {
            const isConflict = err instanceof Error && (err as { code?: string }).code === 'CONFLICT';
            if (!isConflict || attempt === 1) throw err;
            const fresh = await findBloggerByPlatformAccountId(platformAccountId);
            if (fresh) {
              if (isFollowerUpdatedToday(fresh.followerCountUpdatedAt)) {
                blogger = fresh as unknown as Blogger;
                message.info(`检测到并发创建，博主「${blogger.name}」已存在，今日已更新过粉丝数，跳过更新`);
              } else {
                blogger = await saveBlogger(
                  {
                    id: fresh.id,
                    name: fresh.name,
                    bio: fresh.bio,
                    avatarPath: fresh.avatarPath,
                    platform: fresh.platform,
                    platformAccountId: fresh.platformAccountId,
                    platformUrl: fresh.platformUrl,
                    followerCount: Number(values.followerCount) || 0,
                    followerCountUpdatedAt: Date.now(),
                    regions: fresh.regions,
                    storeIds: fresh.storeIds,
                    dataSource: fresh.dataSource
                  },
                  fresh.revision
                );
                message.info(`检测到并发创建，博主「${blogger.name}」已存在，已更新粉丝数为 ${blogger.followerCount}`);
              }
              break;
            }
          }
        }
      }
      if (!blogger) {
        throw new Error('博主创建失败');
      }
      steps.push(`博主「${blogger.name}」`);

      // ── 查重 + 创建：门店（可多个，服务端自动双向同步关联）──
      const createdStores: Store[] = [];
      for (const raw of stores) {
        const storeName = String(raw.name);
        const cityName = raw.cityName ? String(raw.cityName) : '';
        const existingStore = await findStoreByNameAndCity(storeName, cityName).catch(() => null);
        let store: Store;
        if (existingStore) {
          store = existingStore;
          message.info(`门店「${store.name}」已存在，跳过创建`);
          if (!store.bloggerIds.includes(blogger.id)) {
            store = await saveStore(
              {
                id: store.id,
                name: store.name,
                category: store.category,
                averagePriceCents: store.averagePriceCents,
                cityName: store.cityName,
                ...(store.cityCode !== undefined ? { cityCode: store.cityCode } : {}),
                address: store.address,
                latitude: store.latitude,
                longitude: store.longitude,
                dataSource: store.dataSource ?? 'bilibili-capture',
                imagePath: store.imagePath,
                bloggerIds: [...store.bloggerIds, blogger.id],
                tags: store.tags ?? [],
                poiTags: store.poiTags ?? [],
                isLocalSpecialty: store.isLocalSpecialty ?? false,
                ...(store.businessHours !== undefined ? { businessHours: store.businessHours } : {})
              },
              store.revision
            );
          }
        } else {
          store = await saveStore(
            {
              id: undefined,
              name: storeName,
              category: '探店',
              averagePriceCents: typeof raw.averagePriceCents === 'number' ? raw.averagePriceCents : null,
              cityName,
              address: String(raw.address),
              latitude: typeof raw.latitude === 'number' ? raw.latitude : null,
              longitude: typeof raw.longitude === 'number' ? raw.longitude : null,
              dataSource: 'bilibili-capture',
              imagePath: String(values.coverPath),
              bloggerIds: [blogger.id],
              tags: Array.isArray(raw.tags) ? (raw.tags as unknown[]).map(String) : [],
              poiTags: Array.isArray(raw.poiTags) ? (raw.poiTags as unknown[]).map(String) : [],
              isLocalSpecialty: false,
              ...(typeof raw.businessHours === 'string' && raw.businessHours.trim()
                ? { businessHours: raw.businessHours.trim() }
                : {})
            },
            0
          );
        }
        createdStores.push(store);
        steps.push(`门店「${store.name}」`);
      }
      const storeIds = createdStores.map((s) => s.id);

      // ── 查重：视频 ──────────────────────────────────────────
      const bvid = String(values.bvid ?? '');
      const videoId = `video-bilibili-${bvid}`;
      const existingVideo = bvid ? await getVideo(videoId).catch(() => null) : null;
      let video = existingVideo;
      if (video) {
        message.info(`视频「${video.bvid}」已存在，跳过创建`);
      } else {
        const videoMeta = (() => {
          const t = typeof values.title === 'string' ? values.title.trim() : '';
          const vc = values.viewCount;
          const paRaw = values.publishedAt;
          const pa = typeof paRaw === 'number'
            ? paRaw
            : (typeof paRaw === 'string' && /^\d+$/.test(paRaw.trim()) ? Number(paRaw.trim()) : undefined);
          if (t.length > 0 && vc !== undefined && vc !== null && pa !== undefined) {
            return { title: t, viewCount: Number(vc), publishedAt: pa };
          }
          return null;
        })();
        try {
          video = await saveVideo(
            {
              bvid,
              coverPath: String(values.coverPath),
              title: videoMeta?.title,
              viewCount: videoMeta?.viewCount,
              publishedAt: videoMeta?.publishedAt,
              bloggerId: blogger.id,
              storeIds
            },
            0
          );
        } catch (saveErr) {
          const fallback = bvid ? await getVideo(videoId).catch(() => null) : null;
          if (fallback) {
            video = fallback;
            message.info(`视频「${video.bvid}」已存在，跳过创建`);
          } else {
            throw saveErr;
          }
        }
      }
      steps.push(`视频「${video.bvid}」`);

      message.success(`已完成：${steps.join('、')}（可点「一键发布」点亮）`);
    } catch (err) {
      notification.error({
        message: '创建失败',
        description: `${err instanceof Error ? err.message : '未知错误'}${steps.length ? `（已完成：${steps.join('、')}）` : ''}`,
        duration: 10
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handlePublish = async () => {
    const values = form.getFieldsValue(true);
    if (!values.name) {
      message.warning('请先点击「获取博主资料」再发布');
      return;
    }
    const stores = (values.stores as Array<Record<string, unknown>> | undefined) ?? [];
    if (stores.length === 0 || stores.some((s) => !s?.name || !s?.address)) {
      message.warning('门店店名与地址为必填');
      return;
    }
    const platformAccountId = String(values.platformAccountId ?? '');
    const existingBlogger = platformAccountId ? await findBloggerByPlatformAccountId(platformAccountId).catch(() => null) : null;
    if (existingBlogger) {
      // 已存在博主：复用原头像，仅需封面
      if (!values.coverPath) {
        message.warning('请先上传封面');
        return;
      }
    } else {
      // 新博主：头像与封面均需上传
      if (!values.avatarPath || !values.coverPath) {
        message.warning('请先上传头像与封面');
        return;
      }
    }
    const bvid = String(values.bvid ?? '');
    if (!bvid) {
      message.warning('请先填写 BV 号');
      return;
    }
    const videoId = `video-bilibili-${bvid}`;
    setPublishing(true);
    try {
      const platformAccountId = String(values.platformAccountId ?? '');
      const storeNames = stores.map((s) => String(s.name));
      const cityNames = stores.map((s) => (s.cityName ? String(s.cityName) : ''));
      const [existingBlogger, existingStoreList, existingVideo] = await Promise.all([
        platformAccountId
          ? findBloggerByPlatformAccountId(platformAccountId).catch(() => null)
          : Promise.resolve(null),
        Promise.all(storeNames.map((n, i) => findStoreByNameAndCity(n, cityNames[i]).catch(() => null))),
        getVideo(videoId).catch(() => null)
      ]);
      if (!existingBlogger) {
        message.warning('博主尚未创建，请先一键创建');
        return;
      }
      if (existingStoreList.some((s) => !s)) {
        message.warning('部分门店尚未创建，请先一键创建');
        return;
      }
      if (!existingVideo) {
        message.warning('视频尚未创建，请先一键创建');
        return;
      }
      await setBloggerStatus(existingBlogger.id, 'published', existingBlogger.revision);
      for (const st of existingStoreList.filter((s): s is Store => s !== null)) {
        await setStoreStatus(st.id, 'published', st.revision);
      }
      await setVideoStatus(existingVideo.id, 'published', existingVideo.revision);
      message.success('已发布：博主、门店、视频');
      form.resetFields();
      setFetched(null);
      setUid('');
      setBvid('');
      setExistingBlogger(null);
    } catch (err) {
      notification.error({
        message: '发布失败',
        description: err instanceof Error ? err.message : '未知错误',
        duration: 10
      });
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="admin-page">
      <Title level={3}>
        <ApiOutlined /> B站一键采集
      </Title>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        message="填写 UID 或 BV号 一键获取博主/视频信息，头像与封面压缩后上传云端；门店店名与地址手动填写；最后一键创建博主、门店、视频并自动关联。"
      />

      <Card
        title="1. 获取 B站 信息"
        style={{ marginBottom: 16 }}
        extra={
          <Button size="small" icon={<SettingOutlined />} onClick={() => setShowProxy(!showProxy)}>
            代理设置
          </Button>
        }
      >
        {showProxy ? (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message={
              <Space direction="vertical" size={4} style={{ width: '100%' }}>
                <Text>本地代理地址（目前仅支持本地代理；云端采集因云函数出口 IP 被风控已停用）</Text>
                <Space>
                  <Input
                    value={proxyUrl}
                    onChange={(e) => setProxyUrlState(e.target.value)}
                    onBlur={() => setProxyUrl(proxyUrl)}
                    placeholder="http://localhost:8080"
                    style={{ width: 360 }}
                  />
                  <Button size="small" onClick={() => { setProxyUrl(proxyUrl); message.success('已保存'); }}>
                    保存
                  </Button>
                </Space>
                <Text type="secondary">
                  本地运行: python scripts/bili-proxy.py ｜ 隧道: cloudflared tunnel --url http://localhost:8080
                </Text>
              </Space>
            }
          />
        ) : null}
        <Space style={{ marginBottom: 12 }}>
          <Input placeholder="B站 UID" value={uid} onChange={(e) => setUid(e.target.value)} style={{ width: 220 }} />
          <Input placeholder="BV号（如 BV1xx411c7mD）" value={bvid} onChange={(e) => setBvid(e.target.value)} style={{ width: 240 }} />
          <Button type="primary" loading={fetching} onClick={() => void handleFetch()}>
            一键获取
          </Button>
        </Space>
        {fetched ? (
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <Image width={64} height={64} src={avatarPath || proxyImage(fetched.avatarUrl)} style={{ borderRadius: 8, objectFit: 'cover' }} />
            <div>
              <div><Text strong>{fetched.name}</Text> · 粉丝 {fetched.followerCount}</div>
              <div>视频：{fetched.latestVideo?.title ?? '—'}（{fetched.latestVideo?.bvid ?? '—'}）</div>
              <div>发布时间：{formatDate(fetched.latestVideo?.publishedAt)}</div>
            </div>
          </div>
        ) : (
          <Text type="secondary">尚未获取</Text>
        )}
      </Card>
      {existingBlogger ? (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message={`检测到博主「${existingBlogger.name}」已存在（UID: ${existingBlogger.platformAccountId}），将仅更新粉丝数；无需重新上传头像/封面/基本信息。`}
        />
      ) : null}

      <Form
        form={form}
        layout="vertical"
        initialValues={{ stores: [{ name: '', address: '', cityName: '', latitude: null, longitude: null, averagePriceCents: null, tags: [], poiTags: [], businessHours: '' }] }}
      >
        <Card title="2. 自动填充（可修改）" style={{ marginBottom: 16 }}>
          <Space size="large" wrap>
            <Form.Item label="博主昵称" name="name" style={{ width: 240 }}>
              <Input placeholder="获取后自动填充" />
            </Form.Item>
            <Form.Item label="粉丝数" name="followerCount" style={{ width: 160 }}>
              <InputNumber min={0} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item label="平台 UID" name="platformAccountId" style={{ width: 200 }}>
              <Input placeholder="获取后自动填充" />
            </Form.Item>
            <Form.Item label="主页链接" name="platformUrl" style={{ width: 280 }}>
              <Input placeholder="获取后自动填充" />
            </Form.Item>
          </Space>
          <Divider style={{ margin: '8px 0' }} />
          <Space size="large" wrap>
            <Form.Item label="BV号" name="bvid" style={{ width: 220 }}>
              <Input placeholder="获取后自动填充" />
            </Form.Item>
            <Form.Item label="视频标题" name="title" style={{ width: 300 }}>
              <Input placeholder="获取后自动填充" />
            </Form.Item>
            <Form.Item label="播放量" name="viewCount" style={{ width: 140 }}>
              <InputNumber min={0} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item label="发布时间" style={{ width: 220 }}>
              <Text>{formatDate(form.getFieldValue('publishedAt'))}</Text>
            </Form.Item>
          </Space>
          <Divider style={{ margin: '8px 0' }} />
          <Space wrap>
            <Form.Item label="头像（压缩后 cloud://）" name="avatarPath" style={{ width: 320 }}>
              <Input readOnly placeholder="点击右侧按钮上传" />
            </Form.Item>
            <Button icon={<CloudUploadOutlined />} loading={uploadingAvatar} onClick={() => void handleUploadAvatar()}>
              压缩并上传头像
            </Button>
            <Image width={48} height={48} src={avatarPath || proxyImage(fetched?.avatarUrl)} style={{ borderRadius: 8, objectFit: 'cover' }} />
          </Space>
          <div style={{ height: 8 }} />
          <Space wrap>
            <Form.Item label="封面（压缩后 cloud://）" name="coverPath" style={{ width: 320 }}>
              <Input readOnly placeholder="点击右侧按钮上传" />
            </Form.Item>
            <Button icon={<CloudUploadOutlined />} loading={uploadingCover} onClick={() => void handleUploadCover()}>
              压缩并上传封面
            </Button>
            <Image width={86} height={48} src={coverPath || proxyImage(fetched?.latestVideo?.coverUrl)} style={{ borderRadius: 8, objectFit: 'cover' }} />
          </Space>
        </Card>

        <Card title="3. 门店信息（可添加多个）" style={{ marginBottom: 16 }}>
          <Form.Item label="智能识别（门店名 + 空格 + 地址）" style={{ width: 560 }}>
            <Input
              placeholder="如：海角轩 海南省三亚市吉阳区榆海路12号1层"
              value={storeQuick}
              onChange={(e) => handleStoreQuick(e.target.value)}
              allowClear
            />
          </Form.Item>
          <div style={{ height: 8 }} />
          <Form.List name="stores">
            {(fields, { add, remove }) => {
              storeAddRef.current = add;
              return (
                <>
                  {fields.map((field, index) => (
                    <Card
                      key={field.key}
                      size="small"
                      style={{ marginBottom: 8 }}
                      title={`门店 ${index + 1}`}
                      extra={
                        fields.length > 1 ? (
                          <Button size="small" danger icon={<DeleteOutlined />} onClick={() => remove(field.name)}>
                            删除
                          </Button>
                        ) : null
                      }
                    >
                      <Space size="large" wrap>
                        <Form.Item
                          label="店名"
                          name={[field.name, 'name']}
                          rules={[{ required: true, message: '必填' }]}
                          style={{ width: 240 }}
                        >
                          <Input placeholder="如：某某美食店" />
                        </Form.Item>
                        <Form.Item
                          label="地址"
                          name={[field.name, 'address']}
                          rules={[{ required: true, message: '必填' }]}
                          style={{ width: 320 }}
                        >
                          <Input placeholder="如：广东省深圳市福田区金地一路1号" />
                        </Form.Item>
                        <Button icon={<EnvironmentOutlined />} loading={geocoding} onClick={() => void handleGeocodeStore(field.name)}>
                          解析坐标
                        </Button>
                        <Button
                          icon={<ThunderboltOutlined />}
                          loading={enrichingIndex === field.name}
                          onClick={() => void handleEnrichStore(field.name)}
                        >
                          自动补全门店信息
                        </Button>
                      </Space>
                      <Space size="large" wrap>
                        <Form.Item label="城市" name={[field.name, 'cityName']} style={{ width: 200 }}>
                          <Input placeholder="解析后自动填充" />
                        </Form.Item>
                        <Form.Item label="纬度" name={[field.name, 'latitude']} style={{ width: 160 }}>
                          <InputNumber style={{ width: '100%' }} />
                        </Form.Item>
                        <Form.Item label="经度" name={[field.name, 'longitude']} style={{ width: 160 }}>
                          <InputNumber style={{ width: '100%' }} />
                        </Form.Item>
                      </Space>
                      <Space size="large" wrap>
                        <Form.Item label="人均消费（元）" name={[field.name, 'averagePriceCents']} style={{ width: 180 }}>
                          <PriceYuanInput />
                        </Form.Item>
                        <Form.Item
                          label="POI 分类"
                          name={[field.name, 'poiTags']}
                          style={{ width: 300 }}
                          tooltip="一般由「自动补全门店信息」带入，也可手动增删修改；公开页排在平台标签之前"
                        >
                          <Select mode="tags" placeholder="点「自动补全」获取，或输入后回车添加" maxCount={20} />
                        </Form.Item>
                        <Form.Item
                          label="平台标签"
                          name={[field.name, 'tags']}
                          style={{ width: 300 }}
                          tooltip="平台编辑标签，默认空不显示；公开页排在 POI 分类之后"
                        >
                          <Select mode="tags" placeholder="输入后回车添加标签" maxCount={20} />
                        </Form.Item>
                        <Form.Item label="营业时间" name={[field.name, 'businessHours']} style={{ width: 220 }}>
                          <Input placeholder="如 10:00-22:00" maxLength={120} />
                        </Form.Item>
                      </Space>
                    </Card>
                  ))}
                  <Button
                    type="dashed"
                    onClick={() => add({ name: '', address: '', cityName: '', latitude: null, longitude: null, averagePriceCents: null, tags: [], poiTags: [], businessHours: '' })}
                    icon={<PlusOutlined />}
                  >
                    添加门店
                  </Button>
                </>
              );
            }}
          </Form.List>
        </Card>

        <Space>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            loading={submitting}
            disabled={!fetched}
            onClick={() => void handleCreate()}
          >
            一键创建 博主 + 门店 + 视频
          </Button>
          <Button
            type="primary"
            ghost
            icon={<CloudUploadOutlined />}
            loading={publishing}
            disabled={!fetched}
            onClick={() => void handlePublish()}
          >
            一键发布 博主 + 门店 + 视频
          </Button>
          <Button onClick={() => navigate('/bloggers')}>取消</Button>
        </Space>
      </Form>

      {submitting ? <Spin spinning={submitting} fullscreen /> : null}
    </div>
  );
}

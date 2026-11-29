import COS from 'cos-nodejs-sdk-v5';
import { Jimp } from 'jimp';
import { CloudFunctionError } from '../../shared/errors';

/**
 * 云存储目录枚举：与 eat-what/ 下的文件归类保持一致。
 * - stores  → 门店图（eat-what/stores/）
 * - bloggers → 博主头像（eat-what/bloggers/）
 * - videos  → 视频封面（eat-what/videos/）
 */
export type CloudImageDirectory = 'stores' | 'bloggers' | 'videos';

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

// 上传前压缩：最长边不超过该值，输出 JPEG quality，降低云存储体积
const COMPRESS_MAX_DIM = 1080;
const COMPRESS_QUALITY = 82;

/** 将图片压缩为最长边 <= COMPRESS_MAX_DIM 的 JPEG；失败则原样返回（不阻断上传）。 */
async function compressImage(input: Buffer): Promise<Buffer> {
  try {
    const image = await Jimp.read(input);
    const { width, height } = image.bitmap;
    const max = COMPRESS_MAX_DIM;
    if (width > max || height > max) {
      const scale = Math.min(1, max / Math.max(width, height));
      image.resize({ w: Math.round(width * scale), h: Math.round(height * scale) });
    }
    return await image.getBuffer('image/jpeg', { quality: COMPRESS_QUALITY });
  } catch {
    return input;
  }
}

/**
 * 云存储 COS bucket = 真实环境 ID（636c-...）。
 * 注意：不要使用 process.env.TCB_ENV —— 它的值可能是环境名（cloudbase-...），
 * 而 COS bucket 名是真实环境 ID（636c-...），两者不一致会导致 NoSuchBucket。
 * 这里显式使用常量（与数据中 cloud:// 前缀的 envId 完全一致）。
 */
const STORAGE_BUCKET = process.env.STORAGE_BUCKET ?? '636c-cloudbase-d8g56garxf565ee8a-1454002925';
/** cloud:// 前缀的 envName（与既有数据格式一致）。 */
const ENV_NAME = 'cloudbase-d8g56garxf565ee8a';
const TCB_REGION = process.env.TCB_REGION ?? 'ap-shanghai';

/** 列出指定目录下的图片文件，返回可直接用于 image 组件的 cloud:// fileID。 */
export function listCloudImages(directory: CloudImageDirectory): Promise<string[]> {
  const prefix = `eat-what/${directory}/`;
  const cos = new COS({
    getAuthorization(_options, callback) {
      const now = Math.floor(Date.now() / 1000);
      const expiredTime = Number(process.env.TENCENTCLOUD_EXPIRETIME ?? now + 7200);
      callback({
        TmpSecretId: process.env.TENCENTCLOUD_SECRETID ?? '',
        TmpSecretKey: process.env.TENCENTCLOUD_SECRETKEY ?? '',
        SecurityToken: process.env.TENCENTCLOUD_SESSIONTOKEN ?? '',
        StartTime: now,
        ExpiredTime: Number.isFinite(expiredTime) ? expiredTime : now + 7200
      });
    }
  });

  return new Promise((resolve, reject) => {
    cos.getBucket(
      { Bucket: STORAGE_BUCKET, Region: TCB_REGION, Prefix: prefix, MaxKeys: 200 },
      (error, data) => {
        if (error) {
          const detail = error && typeof error === 'object'
            ? (error as { message?: string; code?: string }).message
              ?? (error as { code?: string }).code
              ?? String(error)
            : String(error);
          reject(new CloudFunctionError('UNAVAILABLE', `云存储目录读取失败：${detail}`));
          return;
        }
        const keys = (data.Contents ?? [])
          .map((item) => item.Key as string)
          .filter(isImagePath)
          .sort()
          .map((key) => `cloud://${ENV_NAME}.${STORAGE_BUCKET}/${key}`);
        resolve(keys);
      }
    );
  });
}

function isImagePath(key: string): boolean {
  const lower = key.toLowerCase();
  return IMAGE_EXTENSIONS.has(lower.slice(lower.lastIndexOf('.')));
}

const DOWNLOAD_TIMEOUT_MS = 15000;

function extFromContentType(type: string | undefined, fallbackUrl: string): string {
  const map: Record<string, string> = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif'
  };
  if (type && map[type]) return map[type];
  const lower = fallbackUrl.toLowerCase().split('?')[0];
  const idx = lower.lastIndexOf('.');
  const ext = idx >= 0 ? lower.slice(idx) : '';
  return IMAGE_EXTENSIONS.has(ext) ? ext : '.jpg';
}

/**
 * 将外部图片 URL（如 B站头像/视频封面）下载后上传到云存储指定目录，
 * 返回 cloud:// 文件ID，供表单 avatarPath / coverPath 直接引用。
 *
 * 支持两种模式：
 * 1. sourceUrl — 从 URL 下载（原模式，云端可能被 B站风控）
 * 2. base64Data — 直接接收 base64 编码的图片数据（由本地代理压缩后传入）
 */
/**
 * 校验并清洗调用方指定的文件名（不含目录与扩展名）。
 * 仅允许 [a-zA-Z0-9._-]，拒绝路径穿越（/ \ ..），长度限制 1-120。
 * 返回可直接拼接在 eat-what/${directory}/ 之后的安全基名。
 */
function sanitizeKeyName(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]/g, '-');
  if (!cleaned || cleaned.length > 120 || cleaned.includes('..') || cleaned.includes('/') || cleaned.includes('\\')) {
    throw new CloudFunctionError('INVALID_ARGUMENT', '图片文件名非法');
  }
  return cleaned;
}

export async function uploadImageFromUrl(
  directory: CloudImageDirectory,
  sourceUrl: string,
  base64Data?: string,
  keyName?: string
): Promise<string> {
  let buffer: Buffer;
  let imageExt = '.jpg';

  if (base64Data) {
    // 模式 2：直接使用 base64 数据（已由本地代理压缩）
    buffer = Buffer.from(base64Data, 'base64');
    imageExt = '.jpg';
  } else {
    // 模式 1：从 URL 下载
    if (!/^https?:\/\//i.test(sourceUrl)) {
      throw new CloudFunctionError('INVALID_ARGUMENT', '图片来源链接无效');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
    try {
      const res = await fetch(sourceUrl, { signal: controller.signal, headers: { Referer: 'https://www.bilibili.com/' } });
      if (!res.ok) throw new CloudFunctionError('UNAVAILABLE', `图片下载失败（HTTP ${res.status}）`);
      const contentType = res.headers.get('content-type') ?? undefined;
      const array = await res.arrayBuffer();
      buffer = Buffer.from(array);
      imageExt = extFromContentType(contentType, sourceUrl);
      buffer = await compressImage(buffer);
      imageExt = '.jpg';
    } catch (err) {
      if (err instanceof CloudFunctionError) throw err;
      throw new CloudFunctionError('UNAVAILABLE', '图片下载失败');
    } finally {
      clearTimeout(timer);
    }
  }

  const cos = new COS({
    getAuthorization(_options, callback) {
      const now = Math.floor(Date.now() / 1000);
      callback({
        TmpSecretId: process.env.TENCENTCLOUD_SECRETID ?? '',
        TmpSecretKey: process.env.TENCENTCLOUD_SECRETKEY ?? '',
        SecurityToken: process.env.TENCENTCLOUD_SESSIONTOKEN ?? '',
        StartTime: now,
        ExpiredTime: now + 900
      });
    }
  });

  const safeKeyName = keyName && keyName.trim() ? sanitizeKeyName(keyName.trim()) : '';
  const key = safeKeyName
    ? `eat-what/${directory}/${safeKeyName}${imageExt}`
    : `eat-what/${directory}/${Date.now()}-${Math.floor(Math.random() * 1e9)}${imageExt}`;
  await new Promise<void>((resolve, reject) => {
    cos.putObject(
      { Bucket: STORAGE_BUCKET, Region: TCB_REGION, Key: key, Body: buffer, ContentLength: buffer.length },
      (error) => {
        if (error) {
          const detail = error && typeof error === 'object'
            ? (error as { message?: string }).message ?? String(error)
            : String(error);
          reject(new CloudFunctionError('UNAVAILABLE', `云存储上传失败：${detail}`));
          return;
        }
        resolve();
      }
    );
  });

  return `cloud://${ENV_NAME}.${STORAGE_BUCKET}/${key}`;
}

/** 删除云存储中的图片文件（按 cloud:// fileID 反解 Key）。仅用于图片解除引用后的清理。 */
export async function deleteCloudImage(fileId: string): Promise<void> {
  const prefix = `cloud://${ENV_NAME}.${STORAGE_BUCKET}/`;
  if (!fileId.startsWith(prefix)) {
    throw new CloudFunctionError('INVALID_ARGUMENT', '图片文件标识无效');
  }
  const key = fileId.slice(prefix.length);
  const cos = new COS({
    getAuthorization(_options, callback) {
      const now = Math.floor(Date.now() / 1000);
      callback({
        TmpSecretId: process.env.TENCENTCLOUD_SECRETID ?? '',
        TmpSecretKey: process.env.TENCENTCLOUD_SECRETKEY ?? '',
        SecurityToken: process.env.TENCENTCLOUD_SESSIONTOKEN ?? '',
        StartTime: now,
        ExpiredTime: now + 900
      });
    }
  });
  await new Promise<void>((resolve, reject) => {
    cos.deleteObject(
      { Bucket: STORAGE_BUCKET, Region: TCB_REGION, Key: key },
      (error) => {
        if (error) {
          const detail = error && typeof error === 'object'
            ? (error as { message?: string }).message ?? String(error)
            : String(error);
          reject(new CloudFunctionError('UNAVAILABLE', `云存储删除失败：${detail}`));
          return;
        }
        resolve();
      }
    );
  });
}

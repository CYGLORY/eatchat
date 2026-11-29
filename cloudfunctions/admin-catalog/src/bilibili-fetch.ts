import https from 'node:https';
import { createHash } from 'node:crypto';
import { CloudFunctionError } from '../../shared/errors';

/**
 * 服务端调用 B 站公开接口，按 UID / BVid 获取博主与最新视频元数据。
 *
 * ⚠️ 当前状态：**不可用**。
 * 云函数出站 IP 为腾讯云机房共享 IP，B 站对该网段风控严格，实测持续返回
 * 412 / -412 / -799，本文件内置的 3 次退避重试无法绕过。
 * 管理后台已改为**只走本地代理**（`scripts/bili-proxy.py`），不再调用本函数，
 * 因此该动作虽仍在白名单内，实际已无调用方。
 *
 * 若要恢复云端采集，必须**手动配置一台可靠的服务器**（固定公网 IP、未被风控），
 * 最省事的做法是把 `scripts/bili-proxy.py` 部署到该服务器，再把后台「代理设置」
 * 指向它；本文件目前**没有**内置出站代理支持。
 * 完整说明见 `docs/bilibili-capture.md`。
 *
 * ⚠️ 使用限制（务必阅读仓库根目录的 DISCLAIMER.md）：
 * - 本文件仅作为「对接公开 Web 接口」的技术示例，随项目归档开源。
 * - 不得用于大规模自动化抓取、商业转售，或绕开平台风控与访问控制。
 * - 必须遵守哔哩哔哩用户协议与适用法律；作者不授权、不鼓励任何违规用法，
 *   使用产生的责任由使用者自行承担。
 *
 * 设计要点：
 * - 仅在云函数内调用，反爬逻辑不进客户端，规避浏览器 CORS。
 * - 复用页面请求的 UA + Referer，命中 412 风控时退避重试。
 * - 返回结构对齐 results.csv（昵称/头像/粉丝/BV号/标题/封面/发布时间），
 *   供 web-admin 表单自动填充。
 */

export interface BilibiliVideoPayload {
  bvid: string;
  title: string;
  coverUrl: string;
  publishedAt: number;
  viewCount: number;
}

export interface BilibiliFetchResult {
  uid: string;
  name: string;
  avatarUrl: string;
  followerCount: number;
  platformUrl: string;
  latestVideo?: BilibiliVideoPayload;
}

const USER_INFO_URL = 'https://api.bilibili.com/x/space/acc/info';
const RELATION_STAT_URL = 'https://api.bilibili.com/x/relation/stat';
const SPACE_ARC_URL = 'https://api.bilibili.com/x/space/arc/search';
const VIDEO_VIEW_URL = 'https://api.bilibili.com/x/web-interface/view';

const REQUEST_TIMEOUT_MS = 9000;
const MAX_RETRY = 3;
// 风控规避：两次 B站请求之间至少间隔 3 秒，避免触发「请求过于频繁」
// 测试可设 BILI_MIN_INTERVAL_MS=0 关闭等待
function getMinIntervalMs(): number {
  const raw = Number(process.env.BILI_MIN_INTERVAL_MS);
  return Number.isFinite(raw) && raw >= 0 && raw < 60_000 ? raw : 3000;
}
// 命中风控(412/-412/-799)后的退避时长基准：RETRY_BACKOFF_MS * 第几次重试（对齐 Python 的 10s/20s）
// 测试可设 BILI_RETRY_BACKOFF_MS=0 关闭退避
function getRetryBackoffMs(): number {
  const raw = Number(process.env.BILI_RETRY_BACKOFF_MS);
  return Number.isFinite(raw) && raw >= 0 && raw < 120_000 ? raw : 10_000;
}

// 完整浏览器指纹，贴近真实 Chrome 请求，降低被风控概率
const BROWSER_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  Referer: 'https://www.bilibili.com/',
  Origin: 'https://www.bilibili.com/',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  'Accept-Encoding': 'gzip, deflate, br',
  'Cache-Control': 'no-cache',
  Connection: 'keep-alive',
  'sec-ch-ua': '"Not_A Brand";v="8", "Chromium";v="120", "Google Chrome";v="120"',
  'sec-ch-ua-mobile': '?0',
  'sec-ch-ua-platform': '"Windows"',
  'Sec-Fetch-Site': 'same-site',
  'Sec-Fetch-Mode': 'cors',
  'Sec-Fetch-Dest': 'empty',
  'Upgrade-Insecure-Requests': '1'
};

// ─── WBI 签名（对齐 bilibili-api-python _enc_wbi） ─────────────────────
const NAV_URL = 'https://api.bilibili.com/x/web-interface/nav';
const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
  27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
  37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
  22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52
];

let cachedMixinKey = '';
let cachedMixinKeyAt = 0;
const MIXIN_KEY_TTL_MS = 30 * 60_000;

async function getWbiMixinKey(): Promise<string> {
  const now = Date.now();
  if (cachedMixinKey && now - cachedMixinKeyAt < MIXIN_KEY_TTL_MS) {
    return cachedMixinKey;
  }
  const navData = await fetchBilibiliJsonRaw(NAV_URL);
  const wbiImg = (navData as Record<string, unknown>).wbi_img as Record<string, string> | undefined;
  if (!wbiImg?.img_url || !wbiImg?.sub_url) {
    throw new CloudFunctionError('UNAVAILABLE', '获取 WBI 密钥失败');
  }
  const imgKey = wbiImg.img_url.split('/').pop()!.split('.')[0];
  const subKey = wbiImg.sub_url.split('/').pop()!.split('.')[0];
  const raw = imgKey + subKey;
  cachedMixinKey = MIXIN_KEY_ENC_TAB.map((i) => (i < raw.length ? raw[i] : '')).join('').slice(0, 32);
  cachedMixinKeyAt = now;
  return cachedMixinKey;
}

function encWbi(params: Record<string, string | number | boolean>, mixinKey: string): Record<string, string | number | boolean> {
  const p = { ...params };
  delete p.w_rid;
  p.wts = Math.floor(Date.now() / 1000);
  const query = Object.keys(p)
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(p[k]))}`)
    .join('&');
  p.w_rid = createHash('md5').update(query + mixinKey).digest('hex');
  return p;
}

// ─── 对齐 curl_cffi impersonate=chrome120 的 TLS 指纹 ─────────────────
// 用 Node 内置 https 的 connect 选项逼近，无需原生模块，云端可直接部署。
const CHROME_CIPHERS = [
  'TLS_AES_128_GCM_SHA256',
  'TLS_AES_256_GCM_SHA384',
  'TLS_CHACHA20_POLY1305_SHA256',
  'ECDHE-ECDSA-AES128-GCM-SHA256',
  'ECDHE-RSA-AES128-GCM-SHA256',
  'ECDHE-ECDSA-AES256-GCM-SHA384',
  'ECDHE-RSA-AES256-GCM-SHA384',
  'ECDHE-ECDSA-CHACHA20-POLY1305',
  'ECDHE-RSA-CHACHA20-POLY1305',
  'ECDHE-ECDSA-AES128-SHA256',
  'ECDHE-RSA-AES128-SHA256',
  'ECDHE-ECDSA-AES256-SHA384',
  'ECDHE-RSA-AES256-SHA384',
  'ECDHE-ECDSA-AES256-SHA',
  'ECDHE-RSA-AES256-SHA',
  'AES128-GCM-SHA256',
  'AES256-GCM-SHA384',
  'AES128-SHA256',
  'AES256-SHA256',
  'AES128-SHA',
  'AES256-SHA'
].join(':');

const CHROME_SIGALGS =
  'ecdsa_secp256r1_sha256:rsa_pss_rsae_sha256:rsa_pkcs1_sha256:' +
  'ecdsa_secp384r1_sha384:rsa_pss_rsae_sha384:rsa_pkcs1_sha384:' +
  'rsa_pss_rsae_sha512:rsa_pkcs1_sha512:rsa_pkcs1_sha1:ecdsa_sha1';

const BILI_TLS: https.RequestOptions = {
  ciphers: CHROME_CIPHERS,
  sigalgs: CHROME_SIGALGS,
  ecdhCurve: 'X25519:prime256v1:secp384r1',
  minVersion: 'TLSv1.2',
  maxVersion: 'TLSv1.3'
};

// 串行化所有 B站请求，保证全局最小请求间隔
let biliChain: Promise<void> = Promise.resolve();
let lastBiliRequestAt = 0;

async function throttleBili(): Promise<void> {
  const run = biliChain.then(async () => {
    const wait = getMinIntervalMs() - (Date.now() - lastBiliRequestAt);
    if (wait > 0) await delay(wait);
    lastBiliRequestAt = Date.now();
  });
  biliChain = run.catch(() => undefined);
  return run;
}

interface BiliHttpResponse {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}

/** 用内置 https 发起请求，并套用 Chrome 风格 TLS 指纹（对齐 curl_cffi chrome120） */
function biliFetch(url: string, headers: Record<string, string>): Promise<BiliHttpResponse> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: 'GET',
        headers,
        timeout: REQUEST_TIMEOUT_MS,
        ...BILI_TLS
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          resolve({
            ok: (res.statusCode ?? 0) >= 200 && (res.statusCode ?? 0) < 300,
            status: res.statusCode ?? 0,
            json: async () => JSON.parse(body)
          });
        });
      }
    );
    req.on('timeout', () => req.destroy(new CloudFunctionError('UNAVAILABLE', 'B站接口请求超时')));
    req.on('error', (err) => reject(err));
    req.end();
  });
}

interface BiliEnvelope {
  code: number;
  message?: string;
  data?: unknown;
}

/** 原始请求，不做 WBI 签名，不做风控重试 */
async function fetchBilibiliJsonRaw(url: string): Promise<Record<string, unknown>> {
  await throttleBili();
  const response = await biliFetch(url, BROWSER_HEADERS);
  if (!response.ok) {
    throw new CloudFunctionError('UNAVAILABLE', `B站接口请求失败（HTTP ${response.status}）`);
  }
  const body = (await response.json()) as BiliEnvelope;
  if (body.code !== 0 || body.data === undefined || body.data === null) {
    throw new CloudFunctionError('UNAVAILABLE', `B站接口返回异常：${body.message ?? `code ${body.code}`}`);
  }
  return body.data as Record<string, unknown>;
}

/** 通用 B站请求，支持可选 WBI 签名 + 风控重试 */
async function fetchBilibiliJson(
  baseUrl: string,
  params: Record<string, string | number | boolean> = {},
  options: { wbi?: boolean } = {}
): Promise<Record<string, unknown>> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_RETRY; attempt += 1) {
    try {
      let url: string;
      if (options.wbi) {
        const mixinKey = await getWbiMixinKey();
        const signed = encWbi(params, mixinKey);
        const qs = Object.keys(signed)
          .sort()
          .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(signed[k]))}`)
          .join('&');
        url = `${baseUrl}?${qs}`;
      } else {
        const qs = Object.keys(params)
          .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(params[k]))}`)
          .join('&');
        url = qs ? `${baseUrl}?${qs}` : baseUrl;
      }
      await throttleBili();
      const response = await biliFetch(url, BROWSER_HEADERS);
      if (!response.ok) {
        if (response.status === 412 && attempt < MAX_RETRY) {
          const wait = backoffMs(attempt);
          console.warn(`[bilibili] 412 风控，等待 ${wait / 1000}s 后重试(${attempt}/${MAX_RETRY})`);
          await delay(wait);
          continue;
        }
        throw new CloudFunctionError('UNAVAILABLE', `B站接口请求失败（HTTP ${response.status}）`);
      }
      const body = (await response.json()) as BiliEnvelope;
      if (body.code === 0 && body.data !== undefined && body.data !== null) {
        return body.data as Record<string, unknown>;
      }
      // -403 WBI 密钥过期，清除缓存后重试
      if (body.code === -403 && options.wbi) {
        cachedMixinKey = '';
        cachedMixinKeyAt = 0;
        const wait = backoffMs(attempt);
        console.warn(`[bilibili] WBI 密钥过期(-403)，等待 ${wait / 1000}s 后重试(${attempt}/${MAX_RETRY})`);
        await delay(wait);
        continue;
      }
      // 412 / -412 / -799 等为风控，退避重试
      if ((body.code === 412 || body.code === -412 || body.code === -799) && attempt < MAX_RETRY) {
        const wait = backoffMs(attempt);
        console.warn(`[bilibili] 风控 code=${body.code}，等待 ${wait / 1000}s 后重试(${attempt}/${MAX_RETRY})`);
        await delay(wait);
        continue;
      }
      throw new CloudFunctionError('UNAVAILABLE', `B站接口返回异常：${body.message ?? `code ${body.code}`}`);
    } catch (err) {
      if (err instanceof CloudFunctionError) throw err;
      lastError = err;
      if (attempt < MAX_RETRY) {
        const wait = backoffMs(attempt);
        console.warn(`[bilibili] 请求异常，等待 ${wait / 1000}s 后重试(${attempt}/${MAX_RETRY})`);
        await delay(wait);
        continue;
      }
    }
  }
  const detail = lastError instanceof Error ? lastError.message : String(lastError ?? '未知错误');
  throw new CloudFunctionError('UNAVAILABLE', `B站接口暂时不可用：${detail}`);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 风控退避时长：第几次重试 × 基准（对齐 Python 的 10s/20s） */
function backoffMs(attempt: number): number {
  return getRetryBackoffMs() * attempt;
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

async function fetchUser(uid: string): Promise<{ name: string; avatarUrl: string; followerCount: number }> {
  const info = await fetchBilibiliJson(USER_INFO_URL, { mid: uid });
  const name = asText(info.name);
  if (!name) throw new CloudFunctionError('UNAVAILABLE', '未获取到博主信息');
  const stat = await fetchBilibiliJson(RELATION_STAT_URL, { vmid: uid });
  return {
    name,
    avatarUrl: asText(info.face),
    followerCount: asNumber(stat.follower)
  };
}

async function fetchLatestVideo(uid: string): Promise<BilibiliVideoPayload | undefined> {
  try {
    const data = await fetchBilibiliJson(
      SPACE_ARC_URL,
      { mid: uid, ps: 1, pn: 1, order: 'pubdate' },
      { wbi: true }
    );
    const list = (data.list as Record<string, unknown> | undefined) ?? {};
    const vlist = (list.vlist as unknown[]) ?? [];
    const item = vlist[0] as Record<string, unknown> | undefined;
    if (!item) return undefined;
    return {
      bvid: asText(item.bvid),
      title: asText(item.title),
      coverUrl: asText(item.pic),
      publishedAt: asNumber(item.created) * 1000,
      viewCount: 0
    };
  } catch {
    // 最新视频接口（可能需 WBI 签名）失败不影响博主主体信息
    return undefined;
  }
}

async function fetchVideo(bvid: string): Promise<{
  video: BilibiliVideoPayload;
  uid: string;
  name: string;
  avatarUrl: string;
}> {
  const data = await fetchBilibiliJson(VIDEO_VIEW_URL, { bvid });
  const owner = (data.owner as Record<string, unknown> | undefined) ?? {};
  const stat = (data.stat as Record<string, unknown> | undefined) ?? {};
  const uid = asText(owner.mid);
  if (!uid) throw new CloudFunctionError('UNAVAILABLE', '未获取到视频作者信息');
  const video: BilibiliVideoPayload = {
    bvid: asText(data.bvid),
    title: asText(data.title),
    coverUrl: asText(data.pic),
    publishedAt: asNumber(data.pubdate) * 1000,
    viewCount: asNumber(stat.view)
  };
  return { video, uid, name: asText(owner.name), avatarUrl: asText(owner.face) };
}

export async function fetchBilibili(input: {
  uid?: string;
  bvid?: string;
}): Promise<BilibiliFetchResult> {
  if (input.bvid) {
    const { video, uid, name, avatarUrl } = await fetchVideo(input.bvid);
    const profile = await fetchUser(uid).catch(() => ({ name, avatarUrl, followerCount: 0 }));
    return {
      uid,
      name: profile.name || name,
      avatarUrl: profile.avatarUrl || avatarUrl,
      followerCount: profile.followerCount,
      platformUrl: `https://space.bilibili.com/${uid}`,
      latestVideo: video
    };
  }
  if (input.uid) {
    const { name, avatarUrl, followerCount } = await fetchUser(input.uid);
    const latestVideo = await fetchLatestVideo(input.uid);
    return {
      uid: input.uid,
      name,
      avatarUrl,
      followerCount,
      platformUrl: `https://space.bilibili.com/${input.uid}`,
      latestVideo
    };
  }
  throw new CloudFunctionError('INVALID_ARGUMENT', '需提供 uid 或 bvid');
}

/**
 * 百度地图地点检索/详情 API 封装
 * 通过 baidu-maps-proxy 云函数代理调用，避免浏览器 CORS 限制
 * 文档：https://lbsyun.baidu.com/index.php?title=webapi/place-api
 *
 * 配额（2026-09-11 核对官方「开发者权益」页 https://lbsyun.baidu.com/solutions/privilege）：
 * **地点检索** 个人开发者 100 次/日、企业（试用版）2,000 次/日、企业（授权版）50,000 次/日。
 * 注意：富化一家门店要调 2 次（search 取 uid + detail 取详情），
 * 即个人认证下每天约只能补全 50 家门店。超配额会直接报错。
 *
 * 只从百度取这些字段：门店名、地址（人工确认）、营业时间、人均价格、POI 分类。
 * 电话与评分**刻意不取**（产品决定），详见 EnrichedStoreInfo。
 */

import { app } from './cloudbase';
import { bd09ToGcj02 } from './coordinate-transform';
import { extractRegionCity, rankPlaceCandidates } from './place-match';

export interface BaiduPlaceSearchResult {
  name: string;
  address: string;
  uid: string;
  location: { lat: number; lng: number };
}

export interface BaiduPlaceDetailResult {
  name: string;
  address: string;
  detail_info?: {
    /** 营业时间，形如 "10:00-21:30"；实测可能跨零点，如海底捞 "10:00-07:00" */
    shop_hours?: string;
    /** 人均价格。注意：百度实测返回**字符串**（"93.5"/"24.8"/"110.0"），不是 number */
    price?: string;
    /** 粗分类，形如 "美食;中餐厅" */
    tag?: string;
    /** 细分类，形如 "美食;中餐馆;江浙菜;浙菜" —— 优先用这个，信息量更大 */
    classified_poi_tag?: string;
  };
}

/**
 * 富化结果。只包含确实要落库的字段，外加用于「让人确认匹配对不对」的元信息。
 *
 * 刻意不包含：
 * - `telephone`：产品决定不采集（电话取得到，但不显示、不入库）
 * - 评分（`overall_rating`）：产品决定不采集
 * - `tags`：平台编辑标签由人工在后台填写，自动补全**不得**覆盖它
 */
export interface EnrichedStoreInfo {
  businessHours: string | null;
  averagePriceCents: number | null;
  /** 百度 POI 分类标签，写入 store.poiTags（与平台编辑标签 store.tags 分开存储；后台可手工增删） */
  poiTags: string[];
  /**
   * 命中结果的 GCJ-02 坐标。
   *
   * 百度返回的是 **BD-09**，本项目门店坐标硬约束为 gcj02，所以这里已做转换。
   * 这是「顺带兜底」而不是坐标的权威来源——权威来源是「地址转坐标」（腾讯位置服务，
   * 本身就返回 GCJ-02）。界面只在坐标为空时才回填这几个值。
   */
  latitude: number | null;
  longitude: number | null;
  /** 命中的百度 POI 名称与地址：门店名可能同名多家，必须让操作者看到命中哪一家 */
  matchedName: string | null;
  matchedAddress: string | null;
  /**
   * 匹配是否可靠（地址与命中结果的吻合程度）。
   * false 表示多家候选难分高下，界面应提示「请核对命中的门店是否正确」。
   */
  matchConfident: boolean;
}

/** 云函数调用信封（@cloudbase/js-sdk v3） */
interface CallFunctionEnvelope {
  /** 成功时业务返回值在这里 */
  result?: unknown;
  requestId?: string;
  /**
   * 失败时错误码在这里（网关/安全规则层）。
   * 实测：无会话或安全规则拒绝时，SDK **成功 resolve** 出
   * `{ requestId, code: 'EXCEED_AUTHORITY', message: '...' }`，没有 result 键。
   * 旧实现只读 result，于是把真实错误码吞掉、只报一句模糊的“云函数返回异常”。
   */
  code?: string;
  message?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 把网关层错误码翻成可执行的提示。
 * 函数级安全规则只能配在 CloudBase 控制台，代码里改不了，所以必须说清楚去哪儿改。
 */
function describeGatewayError(functionName: string, code: string, message: string): string {
  switch (code) {
    case 'EXCEED_AUTHORITY':
      return (
        `云函数 ${functionName} 的调用权限未放开（${code}）。` +
        '请在 CloudBase 控制台 → 云函数 → 权限控制，把该函数的 invoke 规则设为 true 或 "auth != null"。'
      );
    case 'FUNCTIONS_TIME_LIMIT_EXCEEDED':
      return `云函数 ${functionName} 执行超时（${code}），请调大该函数超时时间后重试。`;
    case 'FUNCTIONS_NOT_FOUND':
      return `云函数 ${functionName} 不存在（${code}），请确认已部署到当前环境。`;
    case 'PERMISSION_DENIED':
    case 'FUNCTIONS_PERMISSION_DENIED':
      return `没有调用云函数 ${functionName} 的权限（${code}），请检查函数安全规则。`;
    default:
      return `云函数 ${functionName} 调用失败（${code}）：${message || '无详细信息'}`;
  }
}

/**
 * 调用 baidu-maps-proxy 云函数
 *
 * 注意：SDK 信封成功时字段是 `result`，失败时是顶层 `code`/`message`。
 * 两者都要判，否则真实错误码会被吞掉。
 */
async function callProxy(action: string, params: Record<string, unknown>): Promise<unknown> {
  let envelope: CallFunctionEnvelope | undefined;
  try {
    envelope = (await app.callFunction({
      name: 'baidu-maps-proxy',
      data: { action, ...params },
    })) as CallFunctionEnvelope | undefined;
  } catch (err) {
    console.warn('[baidu-maps] callFunction rejected', err);
    throw new Error('百度地图服务调用失败，请稍后重试');
  }

  if (!envelope || typeof envelope !== 'object') {
    console.warn('[baidu-maps] unexpected envelope', envelope);
    throw new Error('云函数 baidu-maps-proxy 返回异常，请稍后重试');
  }

  // 网关层错误：code 在顶层，没有 result
  if (typeof envelope.code === 'string' && envelope.code !== '' && envelope.result === undefined) {
    console.warn('[baidu-maps] gateway error', envelope.code, envelope.message, envelope.requestId);
    throw new Error(describeGatewayError('baidu-maps-proxy', envelope.code, envelope.message ?? ''));
  }

  if (envelope.result === undefined) {
    console.warn('[baidu-maps] missing result', envelope);
    throw new Error('云函数 baidu-maps-proxy 返回异常，请稍后重试');
  }

  return envelope.result;
}

function isPlaceSearchResult(value: unknown): value is BaiduPlaceSearchResult {
  if (!isRecord(value)) return false;
  const location = value.location;
  return (
    typeof value.name === 'string' &&
    typeof value.address === 'string' &&
    typeof value.uid === 'string' &&
    isRecord(location) &&
    typeof location.lat === 'number' &&
    typeof location.lng === 'number'
  );
}

function isPlaceDetailResult(value: unknown): value is BaiduPlaceDetailResult {
  return isRecord(value) && typeof value.name === 'string' && typeof value.address === 'string';
}

/**
 * 百度地点检索：根据名称+城市取候选，再用地址排序挑出最可能的那一家。
 *
 * 匹配与排序逻辑在 place-match.ts（纯函数、可单测）；这里只负责调用与结构校验。
 */
async function searchPlaceCandidates(
  query: string,
  region: string,
  address: string
): Promise<{ best: BaiduPlaceSearchResult | null; confident: boolean }> {
  const res = await callProxy('search', {
    query,
    ...(region ? { region } : {})
  });

  // 未找到地点不是错误：代理返回 ok=false 或空结果时按“无数据”处理
  if (!isRecord(res) || res.ok !== true || !Array.isArray(res.results)) {
    return { best: null, confident: true };
  }

  const { best, confident } = rankPlaceCandidates(
    res.results.filter(isPlaceSearchResult),
    query,
    address
  );
  return { best, confident };
}

/**
 * 百度地点详情：根据 uid 获取详细信息
 */
async function getPlaceDetail(uid: string): Promise<BaiduPlaceDetailResult | null> {
  const res = await callProxy('detail', { uid });

  if (!isRecord(res) || res.ok !== true || !isPlaceDetailResult(res.result)) {
    return null;
  }

  return res.result;
}

/**
 * 把百度 POI 分类字符串转成标签数组。
 * 优先用 `classified_poi_tag`（实测更细：外婆家 → 美食/中餐馆/江浙菜/浙菜），
 * 缺失时退回 `tag`（较粗：美食/中餐厅）。两者都是分号分隔。
 */
function parsePoiTags(detailInfo: BaiduPlaceDetailResult['detail_info']): string[] {
  const raw = detailInfo?.classified_poi_tag?.trim() || detailInfo?.tag?.trim() || '';
  if (!raw) return [];
  const seen = new Set<string>();
  for (const part of raw.split(';')) {
    const tag = part.trim();
    // 去重且忽略空项；tags 落库上限见云端校验（20 项、每项 30 字）
    if (tag && !seen.has(tag)) seen.add(tag);
  }
  return [...seen];
}

/**
 * 把百度返回的价格字符串转成「分」。
 * 百度实测返回字符串（"93.5" / "24.8" / "110.0"），必须显式解析，
 * 不能依赖隐式转换，否则非法值会静默变成 NaN 写进数据库。
 */
function parsePriceCents(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const yuan = Number.parseFloat(raw);
  if (!Number.isFinite(yuan) || yuan < 0) return null;
  return Math.round(yuan * 100);
}

/**
/** 空结果（未匹配到任何门店）时的统一返回值 */
function emptyEnrichment(): EnrichedStoreInfo {
  return {
    businessHours: null,
    averagePriceCents: null,
    poiTags: [],
    latitude: null,
    longitude: null,
    matchedName: null,
    matchedAddress: null,
    matchConfident: true
  };
}

/**
 * 根据门店名称和地址自动获取并丰富门店信息
 *
 * 地址不是摆设：它用来在多个同名候选里挑出正确的那一家。
 * city 可以是完整地区路径（如 浙江省-杭州市-西湖区-北山街道），内部会取出城市名。
 *
 * 注意：每次调用会消耗 **2 次**百度地点检索配额（search + detail）。
 */
export async function enrichStoreInfo(
  storeName: string,
  address: string,
  city: string = '杭州'
): Promise<EnrichedStoreInfo> {
  const region = extractRegionCity(city) || city.trim();

  // 1. 检索候选（按店名检索；region 用城市名，用地址排序）
  const { best: place, confident: matchConfident } = await searchPlaceCandidates(
    storeName,
    region,
    address
  );
  if (!place) {
    return emptyEnrichment();
  }

  const matched = {
    matchedName: place.name ?? null,
    matchedAddress: place.address ?? null,
    matchConfident
  };

  // 百度返回 BD-09，必须转成 GCJ-02 才能与本项目门店坐标体系一致（直接存会偏约 900 米）
  const gcj02 = bd09ToGcj02(place.location.lat, place.location.lng);

  // 2. 获取详情
  const detail = await getPlaceDetail(place.uid);
  if (!detail) {
    return {
      ...emptyEnrichment(),
      ...matched,
      latitude: gcj02.latitude,
      longitude: gcj02.longitude
    };
  }

  // 3. 解析字段
  return {
    businessHours: detail.detail_info?.shop_hours || null,
    averagePriceCents: parsePriceCents(detail.detail_info?.price),
    poiTags: parsePoiTags(detail.detail_info),
    latitude: gcj02.latitude,
    longitude: gcj02.longitude,
    ...matched
  };
}

/**
 * 从 B站 视频描述中提取门店信息（启发式解析）
 */
export function extractStoreInfoFromDescription(description: string): {
  name: string | null;
  address: string | null;
  city: string | null;
} {
  const lines = description.split('\n').map(l => l.trim()).filter(Boolean);

  for (const line of lines) {
    const matchNameAddr = line.match(/(?:店名|店名|店铺)[：:]\s*([^，,。\s]+).*?地址[：:]\s*(.+)/);
    if (matchNameAddr) {
      return { name: matchNameAddr[1].trim(), address: matchNameAddr[2].trim(), city: null };
    }

    const matchAddrName = line.match(/地址[：:]\s*([^，,。\s]+).*?店名[：:]\s*(.+)/);
    if (matchAddrName) {
      return { name: matchAddrName[2].trim(), address: matchAddrName[1].trim(), city: null };
    }

    const matchDash = line.match(/^(.+?)\s*[-－—]\s*(.+)$/);
    if (matchDash && matchDash[2].length > 5) {
      return { name: matchDash[1].trim(), address: matchDash[2].trim(), city: null };
    }
  }

  const firstLine = lines[0] || '';
  return { name: firstLine.slice(0, 50), address: null, city: null };
}

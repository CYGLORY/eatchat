import { CloudFunctionError } from '../../shared/errors';

export interface GeocodeCandidate {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
}

export interface GeocodeInput {
  keyword: string;
  city: string;
  key: string;
}

export type GeocoderAdapter = (input: GeocodeInput) => Promise<GeocodeCandidate[]>;

/**
 * 腾讯位置服务 WebService API（坐标返回 GCJ-02，与 wx.openLocation / 门店 coordinateSystem 一致）。
 * - 地点搜索：https://apis.map.qq.com/ws/place/v1/search
 * - 地址解析：https://apis.map.qq.com/ws/geocoder/v1/
 * 密钥只存在于云函数环境变量 TENCENT_MAP_KEY，不进入小程序客户端。
 */
const PLACE_SEARCH_URL = 'https://apis.map.qq.com/ws/place/v1/search';
const GEOCODER_URL = 'https://apis.map.qq.com/ws/geocoder/v1/';
const MAX_CANDIDATES = 3;
const REQUEST_TIMEOUT_MS = 8000;

function queryString(params: Record<string, string>): string {
  return new URLSearchParams(params).toString();
}

function toCandidate(value: unknown, fallbackName: string): GeocodeCandidate | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  const location = item.location;
  if (!location || typeof location !== 'object' || Array.isArray(location)) return null;
  const latitude = (location as Record<string, unknown>).lat;
  const longitude = (location as Record<string, unknown>).lng;
  if (typeof latitude !== 'number' || !Number.isFinite(latitude)) return null;
  if (typeof longitude !== 'number' || !Number.isFinite(longitude)) return null;
  const name = typeof item.title === 'string' && item.title.trim() ? item.title.trim() : fallbackName;
  const address = typeof item.address === 'string' && item.address.trim() ? item.address.trim() : '';
  return { name, address, latitude, longitude };
}

function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  return fetch(url, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

async function requestJson(url: string): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetchWithTimeout(url);
  } catch {
    throw new CloudFunctionError('UNAVAILABLE', '地图解析服务暂时不可用');
  }
  if (!response.ok) throw new CloudFunctionError('UNAVAILABLE', '地图解析服务暂时不可用');
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new CloudFunctionError('UNAVAILABLE', '地图解析服务返回异常');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new CloudFunctionError('UNAVAILABLE', '地图解析服务返回异常');
  }
  return body as Record<string, unknown>;
}

function requireServiceOk(body: Record<string, unknown>): void {
  if (body.status === 0) return;
  const status = body.status;
  if (status === 199) throw new CloudFunctionError('UNAVAILABLE', '地图解析服务未启用');
  if (status === 311) throw new CloudFunctionError('UNAVAILABLE', '地图解析密钥无效');
  const message = typeof body.message === 'string' ? body.message : '';
  throw new CloudFunctionError('UNAVAILABLE', `地图解析失败${message ? `：${message}` : ''}`);
}

async function placeSearch(input: GeocodeInput): Promise<GeocodeCandidate[]> {
  const url = `${PLACE_SEARCH_URL}?${queryString({
    keyword: input.keyword,
    boundary: `region(${input.city},0)`,
    page_size: String(MAX_CANDIDATES),
    key: input.key
  })}`;
  const body = await requestJson(url);
  requireServiceOk(body);
  const data = body.data;
  if (!Array.isArray(data)) return [];
  return data
    .map((item) => toCandidate(item, input.keyword))
    .filter((candidate): candidate is GeocodeCandidate => candidate !== null)
    .slice(0, MAX_CANDIDATES);
}

async function geocodeAddress(input: GeocodeInput): Promise<GeocodeCandidate[]> {
  const url = `${GEOCODER_URL}?${queryString({
    address: input.keyword,
    region: input.city,
    key: input.key
  })}`;
  const body = await requestJson(url);
  requireServiceOk(body);
  const result = body.result;
  if (!result || typeof result !== 'object' || Array.isArray(result)) return [];
  const candidate = toCandidate({ ...(result as Record<string, unknown>), title: input.keyword }, input.keyword);
  return candidate === null ? [] : [candidate];
}

/** 优先按店名/关键词做地点搜索（POI 命中率高），无结果时退化为地址解析。 */
export async function resolveGeocodeCandidates(input: GeocodeInput): Promise<GeocodeCandidate[]> {
  const place = await placeSearch(input);
  if (place.length > 0) return place;
  const geo = await geocodeAddress(input);
  if (geo.length > 0) return geo;
  // 兜底：若指定了城市但解析失败，去掉 region 全量重试一次，提高门牌地址命中率
  if (input.city) {
    return geocodeAddress({ ...input, city: '' });
  }
  return [];
}

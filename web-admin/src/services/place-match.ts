/**
 * 百度 POI 候选匹配的纯逻辑（无云函数依赖，可单独单元测试）。
 *
 * 为什么要单独一个模块：这些规则决定「自动补全到底补到了哪一家门店」，
 * 是最容易出错也最该被测的部分；而 baidu-maps.ts 会引入 @cloudbase/js-sdk，
 * 放在那里就没法在 node 环境里干净地单测。
 */

/** 地区路径分隔符，与 region-path.ts 保持一致 */
const PATH_SEPARATOR = '-';

/** 参与地址比对时的噪声词：行政区划后缀与过于通用的片段 */
const NOISE_TOKENS = new Set([
  '省', '市', '区', '县', '街道', '镇', '乡', '路', '街', '号', '店',
  '中国', '浙江省', '杭州市'
]);

/** 匹配所需的最小候选字段（BaiduPlaceSearchResult 的结构子集） */
export interface MatchablePlace {
  name: string;
  address: string;
}

/**
 * 从地区路径里取出**城市名**，用于百度检索的 region 参数。
 *
 * 表单里的 cityName 存的是整条路径（浙江省-杭州市-西湖区-北山街道），
 * 而百度 region 只认城市名。实测百度对整条路径也容忍，但那属于未文档化行为，
 * 这里显式取城市名，不依赖它。
 * 直辖市（北京/上海/天津/重庆）取第一段。
 */
export function extractRegionCity(regionPath: string): string {
  const parts = (regionPath ?? '').split(PATH_SEPARATOR).map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) return '';
  if (/^(北京|上海|天津|重庆)/.test(parts[0])) return parts[0];
  return parts[1] ?? parts[0];
}

/**
 * 把地址切成用于比对的有意义片段。
 * 按标点与行政区划后缀切分，丢掉单字片段和噪声词。
 *
 * 导出是为了单测（切分规则本身有实质逻辑）；它是本模块的实现细节，不是对外 API。
 */
export function addressTokens(address: string): string[] {
  const chunks = (address ?? '')
    .split(/[\s,，、;；]+/)
    .flatMap((chunk) => chunk.split(/(?<=[区县市])|(?<=街道)|(?<=路)|(?<=号)|(?<=镇)|(?<=乡)/))
    .map((s) => s.trim())
    .filter(Boolean);
  return chunks.filter((token) => token.length >= 2 && !NOISE_TOKENS.has(token));
}

/**
 * 给候选打分：用操作者填的地址去挑最可能是同一家的那个。
 *
 * 取代原先写死的「优先选地址含 临平区/南苑 的结果」——那只对杭州城东有效，
 * 换个城市或连锁门店（如「海底捞火锅(湖滨银泰店)」）就会选错分店。
 *
 * 导出是为了单测；调用方一般直接用 rankPlaceCandidates。
 */
export function scorePlaceCandidate(
  candidate: MatchablePlace,
  storeName: string,
  address: string
): number {
  let score = 0;
  const candidateName = candidate.name ?? '';
  const candidateAddress = candidate.address ?? '';
  const trimmedName = storeName.trim();

  // 名称完全一致最可信；候选名包含完整店名次之
  if (trimmedName && candidateName === trimmedName) score += 100;
  else if (trimmedName && candidateName.includes(trimmedName)) score += 60;

  // 地址片段吻合度：命中片段越长越可信
  for (const token of addressTokens(address)) {
    if (candidateAddress.includes(token)) score += Math.min(token.length * 4, 20);
  }

  return score;
}

/**
 * 按「门店名 + 地址」给候选排序并判定匹配是否可靠。
 *
 * @returns ranked 排序后的候选（原数组不被修改）；best 首选；confident 是否明显优于次选
 */
export function rankPlaceCandidates<T extends MatchablePlace>(
  candidates: readonly T[],
  storeName: string,
  address: string
): { ranked: T[]; best: T | null; confident: boolean } {
  if (candidates.length === 0) return { ranked: [], best: null, confident: true };

  const scored = candidates.map((candidate, index) => ({
    candidate,
    index,
    score: scorePlaceCandidate(candidate, storeName, address)
  }));
  // 同分时保持百度原始排序，避免把并列选项随意打乱
  scored.sort((a, b) => (b.score - a.score) || (a.index - b.index));

  const ranked = scored.map((item) => item.candidate);
  const confident =
    candidates.length === 1 || scored[0].score > scored[1].score;

  return { ranked, best: ranked[0], confident };
}

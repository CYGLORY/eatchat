import { REGION_TREE } from '../data/regions';
import type { RegionOption } from '../data/regions';

/** 直辖市：选择到省一级即视为完整城市 */
const MUNICIPALITIES = new Set(['北京市', '上海市', '天津市', '重庆市']);

export const REGION_SEPARATOR = '-';

/** 在区划树中查找指定标签路径，返回匹配到的节点链（逐级匹配） */
function findNodePath(labels: string[]): RegionOption[] {
  let level: RegionOption[] = REGION_TREE;
  const matched: RegionOption[] = [];
  for (const label of labels) {
    const node = level.find((n) => n.label === label);
    if (!node) break;
    matched.push(node);
    level = node.children ?? [];
  }
  return matched;
}

/**
 * 在区划树里按 **label** 递归查找某个市级节点，返回「省-市」完整路径。
 */
function findCityPathByLabel(cityLabel: string): string[] | null {
  for (const province of REGION_TREE) {
    for (const city of province.children ?? []) {
      if (city.label === cityLabel) {
        return province.label === cityLabel ? [province.label] : [province.label, city.label];
      }
    }
  }
  return null;
}

/**
 * 把 cityName 的值归一化成「省-市-区县-街道」路径：
 * 首段若是裸城市名（存量脏数据，如「成都市」「成都市-春熙路」）则补全省份，
 * 其余段原样保留。已规范的路径原样返回。
 *
 * 这是读取侧的统一入口：解析（parseRegionPath）与筛选（matchesRegionPrefix）
 * 都先过这里，才能同时兼容规范数据与存量脏数据。
 */
export function normalizeRegionPath(path: string): string {
  const parts = (path ?? '').split(REGION_SEPARATOR).map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) return '';

  const first = parts[0];
  // 首段已是省级（在区划树顶层）则无需补全
  const isProvince = REGION_TREE.some((n) => n.label === first);
  if (isProvince) return parts.join(REGION_SEPARATOR);

  const recovered = findCityPathByLabel(first);
  if (recovered === null) return parts.join(REGION_SEPARATOR);
  return [...recovered, ...parts.slice(1)].join(REGION_SEPARATOR);
}

/**
 * 把「城市名」规范化成 cityName 字段所要求的完整路径。
 *
 * 背景：cityName 的约定是「省-市-区县-街道」完整路径（编辑页按此解析）。
 * 采集页从地址里用正则只能得到裸城市名（如「成都市」），直接入库会让编辑页
 * 解析不到、把城市错填进「街道 / 村镇」。所以写入前统一走这里规范化。
 *
 * 命中区划树 → 返回「省-市」；查不到则原样返回（不丢数据，编辑页仍会落到兜底逻辑）。
 */
export function toRegionPath(cityLabel: string): string {
  const label = (cityLabel ?? '').trim();
  if (!label) return '';
  // 已经是完整路径（含分隔符）就不动
  if (label.includes(REGION_SEPARATOR)) return label;
  const path = findCityPathByLabel(label);
  return path === null ? label : path.join(REGION_SEPARATOR);
}

/**
 * 解析存储的路径字符串（省-市-区县-街道，县及以后选填）为级联选中值与街道。
 * 最长前缀匹配区划树；匹配不上的剩余段归为街道。
 *
 * 会先经 normalizeRegionPath 归一化，因此存量的裸城市名（「成都市」）能正确
 * 落在「城市」而不是「街道」；完整的旧数据照常解析。
 */
export function parseRegionPath(path: string): { cascade: string[]; street: string } {
  // 先归一化：存量脏数据（裸城市名）补齐省份后即可正常逐级匹配
  const labels = normalizeRegionPath(path).split(REGION_SEPARATOR).filter(Boolean);
  const matched = findNodePath(labels);
  return { cascade: matched.map((n) => n.label), street: labels.slice(matched.length).join(REGION_SEPARATOR) };
}

/** 级联选中值与街道拼回存储字符串 */
export function joinRegionPath(cascade: string[], street: string): string {
  const parts = [...cascade.map((s) => s.trim()).filter(Boolean)];
  const st = street.trim();
  if (st) parts.push(st);
  return parts.join(REGION_SEPARATOR);
}

/** 城市是否完整：直辖市选到省即可，其余需选到市一级 */
export function isCascadeComplete(cascade: string[]): boolean {
  if (cascade.length === 0) return false;
  return MUNICIPALITIES.has(cascade[0]) ? cascade.length >= 1 : cascade.length >= 2;
}

/** 列表筛选：存储路径是否以选中级联为前缀（省/市/区县任意粒度） */
export function matchesRegionPrefix(path: string, cascade: string[]): boolean {
  if (cascade.length === 0) return true;
  // 归一化后比较：否则存量为裸城市名（如「成都市」）的门店按「四川省-成都市」筛不出来
  const labels = normalizeRegionPath(path).split(REGION_SEPARATOR).filter(Boolean);
  return cascade.every((seg, i) => labels[i] === seg);
}
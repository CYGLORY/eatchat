/**
 * 生成全国省-市-区县三级静态数据（web-admin/src/data/regions.ts）
 * 数据源：element-china-area-data（民政部行政区划口径）
 * 规整规则：
 *  - 直辖市：将「市辖区」汇总节点的子节点提升为省直辖（路径为 北京市-东城区 两级）
 *  - 「省直辖县级行政区划」：其子节点提升为省直辖
 * 运行：node scripts/build-regions.mjs
 */
import { regionData } from 'element-china-area-data';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

const SKIP_PROVINCE_LEVEL = new Set(['北京市', '上海市', '天津市', '重庆市']);
const MERGE_LABELS = new Set(['市辖区', '省直辖县级行政区划']);

function normalize(node) {
  const children = (node.children ?? []).map(normalize);
  const out = { label: node.label, value: node.label };
  if (children.length > 0) out.children = children;
  return out;
}

const EXTRA_PROVINCES = [
  { label: '台湾省', value: '台湾省' },
  { label: '香港特别行政区', value: '香港特别行政区' },
  { label: '澳门特别行政区', value: '澳门特别行政区' }
];

const tree = [
  ...regionData
    .map((province) => {
      const kids = (province.children ?? []).map(normalize);
      const merged = kids.flatMap((city) =>
        MERGE_LABELS.has(city.label) ? city.children ?? [] : [city]
      );
      const out = { label: province.label, value: province.label };
      if (merged.length > 0) out.children = merged;
      return out;
    })
    .filter((p) => !EXTRA_PROVINCES.some((e) => e.label === p.label)),
  ...EXTRA_PROVINCES
]
  .sort((a, b) => (SKIP_PROVINCE_LEVEL.has(a.label) ? -1 : SKIP_PROVINCE_LEVEL.has(b.label) ? 1 : a.label.localeCompare(b.label, 'zh-CN')));

const header = `/**
 * 全国省-市-区县三级行政区划（自动生成，勿手改）
 * 数据源：element-china-area-data@6.1.0（民政部口径）
 * 直辖市/省直辖县级行政区划已规整为省直辖子节点。
 * 重新生成：node scripts/build-regions.mjs
 */
export interface RegionOption {
  label: string;
  value: string;
  children?: RegionOption[];
}

export const REGION_TREE: RegionOption[] = `;

const body = JSON.stringify(tree, null, 0)
  .replace(/"/g, "'")
  .replace(/'label'/g, 'label')
  .replace(/'value'/g, 'value')
  .replace(/'children'/g, 'children');

const out = `${header}${body};\n`;
writeFileSync(join(ROOT, 'src', 'data', 'regions.ts'), out);
console.log('written regions.ts, bytes:', Buffer.byteLength(out));
console.log('provinces:', tree.length);
console.log('sample BJ:', JSON.stringify(tree.find((p) => p.label === '北京市')).substring(0, 160));
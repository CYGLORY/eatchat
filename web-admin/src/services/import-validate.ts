import type { ImportType } from '../models/catalog';
import type { BloggerDraft } from '../models/blogger';
import type { StoreDraft } from '../models/store';
import type { ResolveImportResult } from '../models/api';
import { fieldsOf } from './import-fields';

export interface MappedRow {
  rowIndex: number; // 文件数据行号（0 基，预览表用 rowIndex+2 显示）
  values: Record<string, string>;
}

export interface RowIssue {
  rowIndex: number;
  message: string;
  hard: boolean;
}

const SPLIT_RE = /[、;,，；\n]/;

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[\s_（）()]/g, '');
}

const HEADER_ALIAS: Record<string, string> = {
  昵称: 'name',
  name: 'name',
  名称: 'name',
  b站uid: 'platformAccountId',
  b站id: 'platformAccountId',
  uid: 'platformAccountId',
  platformaccountid: 'platformAccountId',
  粉丝数: 'followerCount',
  followercount: 'followerCount',
  覆盖区域: 'regions',
  regions: 'regions',
  城市: 'cityName',
  cityname: 'cityName',
  分类: 'category',
  category: 'category',
  地址: 'address',
  address: 'address',
  纬度: 'latitude',
  latitude: 'latitude',
  经度: 'longitude',
  longitude: 'longitude',
  人均: 'averagePriceCents',
  averagepricecents: 'averagePriceCents',
  标签: 'tags',
  tags: 'tags',
  本地特色: 'isLocalSpecialty',
  islocalspecialty: 'isLocalSpecialty',
  营业时间: 'businessHours',
  businesshours: 'businessHours',
  简介: 'bio',
  bio: 'bio',
  主页链接: 'platformUrl',
  platformurl: 'platformUrl'
};

/** 返回 targetFieldKey → CSV 列下标 的映射 */
export function autoMapColumns(headers: string[], type: ImportType): Record<string, number> {
  const mapping: Record<string, number> = {};
  headers.forEach((header, index) => {
    const key = HEADER_ALIAS[normalizeHeader(header)] ?? HEADER_ALIAS[header];
    if (key && fieldsOf(type).some((f) => f.key === key) && mapping[key] === undefined) {
      mapping[key] = index;
    }
  });
  return mapping;
}

export function buildMappedRows(rows: string[][], mapping: Record<string, number>): MappedRow[] {
  return rows.map((row, index) => {
    const values: Record<string, string> = {};
    Object.entries(mapping).forEach(([key, col]) => {
      values[key] = (row[col] ?? '').trim();
    });
    return { rowIndex: index, values };
  });
}

/** 行级校验：硬错误（hard）阻塞写入，软校验仅提示 */
export function validateRow(type: ImportType, row: MappedRow): RowIssue[] {
  const issues: RowIssue[] = [];
  const v = row.values;
  const fail = (message: string) => issues.push({ rowIndex: row.rowIndex, message, hard: true });

  if (type === 'blogger') {
    const uid = v.platformAccountId ?? '';
    if (!uid) {
      fail('B站UID为必填');
    } else if (!/^\d+$/.test(uid)) {
      fail('B站UID必须为数字');
    }
    // 昵称由导入时按 UID 从 B站 实时拉取填充，CSV 可只提供 UID 一列
    if (v.followerCount && !/^\d+$/.test(v.followerCount)) {
      fail('粉丝数非数字');
    }
    if (v.platformUrl && !/^https?:\/\//.test(v.platformUrl)) {
      issues.push({ rowIndex: row.rowIndex, message: '主页链接需以 http(s):// 开头', hard: false });
    }
  } else {
    if (!v.name) fail('门店名称为必填');
    if (!v.cityName) fail('城市为必填');
    if (v.latitude && Number.isNaN(Number(v.latitude))) fail('纬度非数字');
    if (v.longitude && Number.isNaN(Number(v.longitude))) fail('经度非数字');
    if (v.averagePriceCents && !/^\d+(\.\d{1,2})?$/.test(v.averagePriceCents)) fail('人均消费需为非负金额（最多两位小数）');
  }
  return issues;
}

function splitArray(value: string): string[] {
  return value
    .split(SPLIT_RE)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseBool(value: string): boolean {
  return ['是', 'true', '1', 'y', 'yes'].includes(value.trim().toLowerCase());
}

export function toBloggerDraft(row: MappedRow, now: number): BloggerDraft {
  const uid = row.values.platformAccountId ?? '';
  return {
    name: row.values.name ?? '',
    bio: row.values.bio ?? '',
    avatarPath: '',
    platform: 'bilibili',
    platformAccountId: uid,
    platformUrl: row.values.platformUrl || `https://space.bilibili.com/${uid}`,
    followerCount: row.values.followerCount ? Number(row.values.followerCount) : 0,
    followerCountUpdatedAt: now,
    regions: splitArray(row.values.regions ?? ''),
    storeIds: [],
    dataSource: 'import-web'
  };
}

export function toStoreDraft(row: MappedRow): StoreDraft {
  return {
    name: row.values.name ?? '',
    category: row.values.category || '未分类',
    averagePriceCents: row.values.averagePriceCents ? Math.round(Number(row.values.averagePriceCents) * 100) : null,
    cityName: row.values.cityName ?? '',
    address: row.values.address ?? '',
    latitude: row.values.latitude ? Number(row.values.latitude) : null,
    longitude: row.values.longitude ? Number(row.values.longitude) : null,
    dataSource: 'import-web',
    imagePath: '',
    bloggerIds: [],
    tags: splitArray(row.values.tags ?? ''),
    isLocalSpecialty: row.values.isLocalSpecialty ? parseBool(row.values.isLocalSpecialty) : false,
    businessHours: row.values.businessHours || undefined
  };
}

/* ============ 行计划（校验 + 预判动作） ============ */

export type RowAction = 'new' | 'update' | 'skip' | 'fail';

export interface RowPlan {
  rowIndex: number;
  action: RowAction;
  message?: string;
  name?: string;
}

/**
 * 由行校验结果 + resolveImport 预检结果推导每行动作：
 * - 硬校验错误 → fail（不写入）
 * - blogger 已存在且昵称不一致 → skip（避免同 UID 重复建档）
 * - blogger 已存在 → update（仅更 followerCount）
 * - store 已存在 → skip
 * - 其余 → new
 */
export function buildRowPlans(
  type: ImportType,
  rows: MappedRow[],
  issues: RowIssue[],
  resolve: ResolveImportResult | null
): RowPlan[] {
  const resolveByIndex = new Map((resolve?.results ?? []).map((r) => [r.rowIndex, r]));
  return rows.map((row) => {
    const hard = issues.find((i) => i.rowIndex === row.rowIndex && i.hard);
    if (hard) return { rowIndex: row.rowIndex, action: 'fail', message: hard.message };
    const hit = resolveByIndex.get(row.rowIndex);
    if (type === 'blogger') {
      if (hit?.exists) {
        if (hit.nameMatches === false) {
          return {
            rowIndex: row.rowIndex,
            action: 'skip',
            message: '同UID但昵称不同，为避免重复建档已跳过'
          };
        }
        return {
          rowIndex: row.rowIndex,
          action: 'update',
          message: `粉丝数更新为 ${row.values.followerCount || 0}`
        };
      }
      return { rowIndex: row.rowIndex, action: 'new', message: '将新增' };
    }
    if (hit?.exists) {
      return { rowIndex: row.rowIndex, action: 'skip', message: '同城市同名门店已存在，已跳过' };
    }
    return { rowIndex: row.rowIndex, action: 'new', message: '将新增' };
  });
}

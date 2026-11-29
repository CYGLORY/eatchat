import type { ImportType } from '../models/catalog';

export type FieldType = 'text' | 'int' | 'float' | 'array' | 'bool';

export interface FieldDef {
  key: string;
  label: string;
  required?: boolean;
  type: FieldType;
  hint?: string;
}

export const BLOGGER_FIELDS: FieldDef[] = [
  { key: 'name', label: '昵称', required: true, type: 'text' },
  { key: 'platformAccountId', label: 'B站UID', required: true, type: 'int', hint: '数字字符串，如 618530' },
  { key: 'platformUrl', label: '主页链接', type: 'text', hint: '默认自动生成' },
  { key: 'followerCount', label: '粉丝数', type: 'int', hint: '非负整数' },
  { key: 'regions', label: '覆盖城市', type: 'array', hint: '多个用、分隔' },
  { key: 'bio', label: '简介', type: 'text' }
];

export const STORE_FIELDS: FieldDef[] = [
  { key: 'name', label: '门店名称', required: true, type: 'text' },
  { key: 'category', label: '分类', type: 'text', hint: '如：美食/小吃/饮品/正餐' },
  { key: 'cityName', label: '城市', required: true, type: 'text' },
  { key: 'address', label: '地址', type: 'text' },
  { key: 'latitude', label: '纬度', type: 'float', hint: '可选，6 位小数' },
  { key: 'longitude', label: '经度', type: 'float', hint: '可选，6 位小数' },
  { key: 'averagePriceCents', label: '人均消费(元)', type: 'float', hint: '单位：元，保留两位小数' },
  { key: 'tags', label: '标签', type: 'array', hint: '多个用、分隔' },
  { key: 'isLocalSpecialty', label: '本地特色', type: 'bool', hint: '是/否' },
  { key: 'businessHours', label: '营业时间', type: 'text' }
];

export function fieldsOf(type: ImportType): FieldDef[] {
  return type === 'blogger' ? BLOGGER_FIELDS : STORE_FIELDS;
}

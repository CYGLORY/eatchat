import { describe, expect, it } from 'vitest';
import {
  joinRegionPath,
  matchesRegionPrefix,
  normalizeRegionPath,
  parseRegionPath,
  toRegionPath
} from '../../web-admin/src/services/region-path';

/**
 * 回归：门店编辑页「城市」被错填进「街道 / 村镇」。
 *
 * 现象：B站一键采集把 cityName 写成裸城市名（如「成都市」），
 * 而 cityName 的约定是「省-市-区县-街道」完整路径，于是编辑页
 * parseRegionPath 在顶层匹配不到任何一级，把整串当成街道。
 *
 * 两侧修复：
 *  - toRegionPath：采集写入前把裸城市名规范化成「省-市」
 *  - parseRegionPath：存量脏数据按城市名回查，自动归位
 */

describe('toRegionPath：把裸城市名规范成完整路径', () => {
  it('普通地级市补全省份', () => {
    expect(toRegionPath('成都市')).toBe('四川省-成都市');
    expect(toRegionPath('杭州市')).toBe('浙江省-杭州市');
    expect(toRegionPath('深圳市')).toBe('广东省-深圳市');
    expect(toRegionPath('沈阳市')).toBe('辽宁省-沈阳市');
  });

  it('直辖市保持单级', () => {
    expect(toRegionPath('北京市')).toBe('北京市');
    expect(toRegionPath('重庆市')).toBe('重庆市');
    expect(toRegionPath('上海市')).toBe('上海市');
  });

  it('已是完整路径时原样返回', () => {
    expect(toRegionPath('四川省-成都市')).toBe('四川省-成都市');
    expect(toRegionPath('浙江省-杭州市-西湖区')).toBe('浙江省-杭州市-西湖区');
  });

  it('查不到的城市原样返回，不丢数据', () => {
    expect(toRegionPath('香港')).toBe('香港');
    expect(toRegionPath('不存在市')).toBe('不存在市');
  });

  it('空值安全', () => {
    expect(toRegionPath('')).toBe('');
    expect(toRegionPath('   ')).toBe('');
  });
});

describe('parseRegionPath：裸城市名不再落进街道', () => {
  it('直接修复本次报告的问题：成都市 应进城市，不进街道', () => {
    const r = parseRegionPath('成都市');
    expect(r.cascade).toEqual(['四川省', '成都市']);
    expect(r.street).toBe('');
  });

  it('裸城市名带街道时，城市进级联、街道留街道', () => {
    const r = parseRegionPath('成都市-春熙路');
    expect(r.cascade).toEqual(['四川省', '成都市']);
    expect(r.street).toBe('春熙路');
  });

  it('旧数据「西宁市」同样归位到城市（不再当街道）', () => {
    const r = parseRegionPath('西宁市');
    expect(r.cascade).toEqual(['青海省', '西宁市']);
    expect(r.street).toBe('');
  });

  it('完整路径照常解析（兜底不影响正常数据）', () => {
    const r = parseRegionPath('浙江省-杭州市-西湖区-北山街道');
    expect(r.cascade).toEqual(['浙江省', '杭州市', '西湖区']);
    expect(r.street).toBe('北山街道');
  });

  it('直辖市路径照常解析', () => {
    const r = parseRegionPath('重庆市-渝中区');
    expect(r.cascade).toEqual(['重庆市', '渝中区']);
    expect(r.street).toBe('');
  });

  it('无法识别的值仍落进街道，保证保存不丢数据', () => {
    const r = parseRegionPath('某个不存在的乡镇');
    expect(r.cascade).toEqual([]);
    expect(r.street).toBe('某个不存在的乡镇');
  });

  it('空值安全', () => {
    expect(parseRegionPath('')).toEqual({ cascade: [], street: '' });
  });
});

describe('写入→解析 往返一致', () => {
  it('采集写入规范化后，编辑页能正确还原城市', () => {
    for (const raw of ['成都市', '杭州市', '北京市', '深圳市']) {
      const stored = toRegionPath(raw);
      const parsed = parseRegionPath(stored);
      expect(parsed.cascade.length, `${raw} 应有城市级`).toBeGreaterThan(0);
      expect(parsed.street, `${raw} 不应有街道残留`).toBe('');
      // 往返后拼回的路径不变
      expect(joinRegionPath(parsed.cascade, parsed.street)).toBe(stored);
    }
  });
});

describe('normalizeRegionPath：读取侧统一归一化', () => {
  it('裸城市名补齐省份', () => {
    expect(normalizeRegionPath('成都市')).toBe('四川省-成都市');
    expect(normalizeRegionPath('成都市-春熙路')).toBe('四川省-成都市-春熙路');
  });

  it('已规范的路径原样返回（幂等）', () => {
    for (const p of ['四川省-成都市', '四川省-成都市-武侯区', '浙江省-杭州市-西湖区-北山街道']) {
      expect(normalizeRegionPath(p)).toBe(p);
      expect(normalizeRegionPath(normalizeRegionPath(p))).toBe(p);
    }
  });

  it('直辖市与无法识别的值原样返回', () => {
    expect(normalizeRegionPath('北京市')).toBe('北京市');
    expect(normalizeRegionPath('某个不存在的乡镇')).toBe('某个不存在的乡镇');
  });

  it('空值安全', () => {
    expect(normalizeRegionPath('')).toBe('');
  });
});

describe('matchesRegionPrefix：存量脏城市也能被筛出来', () => {
  it('裸城市名的门店按「四川省-成都市」筛选能命中', () => {
    expect(matchesRegionPrefix('成都市', ['四川省', '成都市'])).toBe(true);
  });

  it('裸城市名带街道时同样能命中市级筛选', () => {
    expect(matchesRegionPrefix('成都市-春熙路', ['四川省', '成都市'])).toBe(true);
  });

  it('规范数据的筛选行为不变', () => {
    expect(matchesRegionPrefix('浙江省-杭州市-西湖区', ['浙江省', '杭州市'])).toBe(true);
    expect(matchesRegionPrefix('浙江省-杭州市-西湖区', ['浙江省', '宁波市'])).toBe(false);
    expect(matchesRegionPrefix('四川省-成都市-武侯区', ['浙江省'])).toBe(false);
  });

  it('省级筛选对裸城市名也成立', () => {
    expect(matchesRegionPrefix('成都市', ['四川省'])).toBe(true);
  });

  it('空筛选条件放行全部', () => {
    expect(matchesRegionPrefix('成都市', [])).toBe(true);
  });
});

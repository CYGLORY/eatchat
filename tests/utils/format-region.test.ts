import { describe, expect, it } from 'vitest';
import { minRegionLabel } from '../../miniprogram/utils/format';

describe('minRegionLabel', () => {
  it('keeps the smallest region of a full path', () => {
    expect(minRegionLabel('安徽省-宣城市-郎溪县')).toBe('郎溪县');
    expect(minRegionLabel('广东省-广州市-天河区')).toBe('天河区');
    expect(minRegionLabel('北京市-朝阳区')).toBe('朝阳区');
  });

  it('keeps the city when no district level exists', () => {
    expect(minRegionLabel('安徽省-宣城市')).toBe('宣城市');
    expect(minRegionLabel('广东省-广州市')).toBe('广州市');
  });

  it('keeps the value for a single-segment legacy region', () => {
    expect(minRegionLabel('西宁市')).toBe('西宁市');
    expect(minRegionLabel('沈阳')).toBe('沈阳');
  });

  it('keeps the street as the smallest level when present', () => {
    expect(minRegionLabel('广东省-广州市-天河区-体育西路')).toBe('体育西路');
  });

  it('falls back to the raw input for an empty or whitespace path', () => {
    expect(minRegionLabel('')).toBe('');
    expect(minRegionLabel('  ')).toBe('  ');
  });
});

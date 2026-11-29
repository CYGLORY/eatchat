import { describe, expect, it } from 'vitest';
import {
  allowedSort,
  allowedValue,
  asRecord,
  exactBoolean,
  optionalBoolean,
  optionalText,
  pageSize,
  requiredAction,
  requiredId,
  requiredInteger,
  requiredNumber,
  requiredStringArray,
  requiredText
} from '../../cloudfunctions/shared/validation';
describe('cloud validation', () => {
  it('normalizes safe strings', () => { expect(requiredAction(' list ')).toBe('list'); expect(optionalText(' 食堂 ', 10)).toBe('食堂'); expect(requiredId('store-1')).toBe('store-1'); });
  it('clamps page size', () => { expect(pageSize(0)).toBe(1); expect(pageSize(99)).toBe(20); });
  it('validates allowlists and booleans', () => { expect(allowedSort('latest', ['latest', 'distance'] as const, 'latest')).toBe('latest'); expect(optionalBoolean(false)).toBe(false); expect(() => optionalBoolean('yes')).toThrow(); });
  it('rejects invalid records and text', () => { expect(() => asRecord([])).toThrow(); expect(() => optionalText('abcdef', 3)).toThrow(); expect(() => requiredId('../x')).toThrow(); });
  it('validates required primitive fields within configured bounds', () => {
    expect(requiredText(' 门店 ', 10)).toBe('门店');
    expect(requiredNumber(2.5, 0, 10)).toBe(2.5);
    expect(requiredInteger(2, 1, 3)).toBe(2);
    expect(exactBoolean(false)).toBe(false);
    expect(allowedValue('published', ['draft', 'published'] as const)).toBe('published');
    expect(() => requiredText('   ', 10)).toThrow();
    expect(() => requiredNumber(Infinity, 0, 10)).toThrow();
    expect(() => requiredInteger(1.2, 1, 3)).toThrow();
    expect(() => exactBoolean('false')).toThrow();
    expect(() => allowedValue('offline', ['draft', 'published'] as const)).toThrow();
  });
  it('validates every bounded string-array member', () => {
    expect(requiredStringArray([' 门店 ', '博主'], 2, 10)).toEqual(['门店', '博主']);
    expect(() => requiredStringArray(['门店', 1], 2, 10)).toThrow();
    expect(() => requiredStringArray(['门店', '博主', '视频'], 2, 10)).toThrow();
    expect(() => requiredStringArray(['门店名称'], 2, 3)).toThrow();
  });
});

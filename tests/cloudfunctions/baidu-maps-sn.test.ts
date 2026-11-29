import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * 回归测试：百度 SN 签名的参数编码规则。
 *
 * 背景（已实测复现的线上故障）：`encodeURIComponent` 会保留 ! ' ( ) * 这五个
 * RFC3986 子分隔符，而百度服务端按 RFC3986 处理，于是参数值里出现这些字符时
 * 返回 status 211「APP SN校验失败」。受影响的是真实 B 站门店名，例如
 * 「外婆家(西湖断桥店)」「星巴克(杭州九堡龙湖芳天街店)」。
 *
 * 这里从云函数源码里抽出 encodeParameter 实现来测，保证测的是线上真正跑的代码，
 * 而不是测试文件里另抄一份（那样两边会漂移）。
 */

const SOURCE_PATH = resolve(process.cwd(), 'cloudfunctions/baidu-maps-proxy/index.js');
const source = readFileSync(SOURCE_PATH, 'utf8');

function loadEncodeParameter(): (value: string) => string {
  const match = /function encodeParameter\(value\)\s*\{([\s\S]*?)\n\}/.exec(source);
  if (!match) throw new Error('未能从 baidu-maps-proxy/index.js 中抽取 encodeParameter');
  return new Function('value', match[1]) as (value: string) => string;
}

const encodeParameter = loadEncodeParameter();

describe('百度 SN 参数编码（RFC3986）', () => {
  it('转义 RFC3986 子分隔符 ! \' ( ) *', () => {
    expect(encodeParameter('(')).toBe('%28');
    expect(encodeParameter(')')).toBe('%29');
    expect(encodeParameter('*')).toBe('%2A');
    expect(encodeParameter("'")).toBe('%27');
    expect(encodeParameter('!')).toBe('%21');
  });

  it('真实门店名（含括号）不再留下裸括号', () => {
    expect(encodeParameter('外婆家(西湖断桥店)')).toBe(
      '%E5%A4%96%E5%A9%86%E5%AE%B6%28%E8%A5%BF%E6%B9%96%E6%96%AD%E6%A1%A5%E5%BA%97%29'
    );
    expect(encodeParameter('星巴克(杭州九堡龙湖国芳天街店)')).not.toContain('(');
    expect(encodeParameter('星巴克(杭州九堡龙湖国芳天街店)')).not.toContain(')');
  });

  it('保持 encodeURIComponent 的既有正确行为（逗号、斜杠、加号、&、=）', () => {
    expect(encodeParameter('a,b')).toBe('a%2Cb');
    expect(encodeParameter('a/b')).toBe('a%2Fb');
    expect(encodeParameter('a+b')).toBe('a%2Bb');
    expect(encodeParameter('A&B=C')).toBe('A%26B%3DC');
  });

  it('中文与空格按 UTF-8 百分号编码', () => {
    expect(encodeParameter('海底捞 火锅')).toBe('%E6%B5%B7%E5%BA%95%E6%8D%9E%20%E7%81%AB%E9%94%85');
  });

  it('未改动普通字母数字', () => {
    expect(encodeParameter('Store123')).toBe('Store123');
  });

  it('编码结果可安全拼进 URL（不含裸括号或裸星号）', () => {
    for (const value of ['外婆家(西湖断桥店)', "o'brien", 'a*b', '星巴克(杭州九堡龙湖国芳天街店)']) {
      const encoded = encodeParameter(value);
      expect(encoded).not.toMatch(/[()*']/);
    }
  });
});

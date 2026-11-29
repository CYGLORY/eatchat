import { describe, expect, it } from 'vitest';
import {
  addressTokens,
  extractRegionCity,
  rankPlaceCandidates,
  scorePlaceCandidate
} from '../../web-admin/src/services/place-match';

/**
 * 门店自动补全的匹配逻辑测试。
 *
 * 背景：原先 baidu-maps.ts 里写死了「优先选地址含 临平区/南苑 的结果」，
 * 那只对杭州城东有效；换城市或连锁门店必然选错分店。
 * 这里覆盖取代它的「按地址打分排序」规则。
 */

describe('extractRegionCity', () => {
  it('从完整地区路径里取出城市名', () => {
    expect(extractRegionCity('浙江省-杭州市-西湖区-北山街道')).toBe('杭州市');
    expect(extractRegionCity('浙江省-杭州市')).toBe('杭州市');
  });

  it('直辖市取第一段', () => {
    expect(extractRegionCity('北京市-朝阳区')).toBe('北京市');
    expect(extractRegionCity('上海市')).toBe('上海市');
    expect(extractRegionCity('重庆市-渝中区-解放碑街道')).toBe('重庆市');
  });

  it('只有省一级时退回该段，避免返回空 region', () => {
    expect(extractRegionCity('浙江省')).toBe('浙江省');
  });

  it('空值安全', () => {
    expect(extractRegionCity('')).toBe('');
  });

  it('容忍多余空格与空段', () => {
    expect(extractRegionCity(' 浙江省 - 杭州市 - 西湖区 ')).toBe('杭州市');
  });
});

describe('addressTokens', () => {
  it('切出有区分度的片段', () => {
    expect(addressTokens('浙江省杭州市西湖区北山路10号')).toContain('北山路');
  });

  it('丢掉噪声词与单字片段', () => {
    const tokens = addressTokens('浙江省杭州市西湖区北山路10号');
    for (const noise of ['浙江省', '杭州市', '号']) {
      expect(tokens).not.toContain(noise);
    }
  });
});

describe('scorePlaceCandidate', () => {
  const base = { name: '海底捞火锅(湖滨银泰店)', address: '浙江省杭州市上城区延安路239号' };

  it('名称完全一致得分最高', () => {
    const exact = scorePlaceCandidate(base, '海底捞火锅(湖滨银泰店)', '');
    const partial = scorePlaceCandidate(base, '海底捞火锅', '');
    expect(exact).toBeGreaterThan(partial);
  });

  it('地址吻合会加分', () => {
    const withAddress = scorePlaceCandidate(base, '海底捞火锅', '上城区延安路239号');
    const withoutAddress = scorePlaceCandidate(base, '海底捞火锅', '');
    expect(withAddress).toBeGreaterThan(withoutAddress);
  });
});

describe('rankPlaceCandidates', () => {
  const candidates = [
    { name: '外婆家(湖滨店)', address: '浙江省杭州市上城区湖滨街道平海路245号' },
    { name: '外婆家(西湖断桥店)', address: '浙江省杭州市西湖区北山路10号' },
    { name: '外婆家(之江银泰店)', address: '浙江省杭州市西湖区转塘街道珊瑚沙路49号' }
  ];

  it('按地址挑出正确分店（取代写死的临平区/南苑偏好）', () => {
    const { best, confident } = rankPlaceCandidates(candidates, '外婆家', '浙江省杭州市西湖区北山路10号');
    expect(best?.name).toBe('外婆家(西湖断桥店)');
    expect(confident).toBe(true);
  });

  it('换一个地址会挑到另一家，证明不是写死偏好', () => {
    const { best } = rankPlaceCandidates(candidates, '外婆家', '上城区湖滨街道平海路245号');
    expect(best?.name).toBe('外婆家(湖滨店)');
  });

  it('无法区分时报告 unreliable，界面据此提示人工核对', () => {
    const same = [
      { name: '某连锁店(一店)', address: '浙江省杭州市上城区同一条路1号' },
      { name: '某连锁店(二店)', address: '浙江省杭州市上城区同一条路2号' }
    ];
    // 地址为空 → 两个候选同分
    const { confident } = rankPlaceCandidates(same, '某连锁店', '');
    expect(confident).toBe(false);
  });

  it('单一候选视为可靠', () => {
    const { confident, best } = rankPlaceCandidates([candidates[0]], '外婆家', '');
    expect(confident).toBe(true);
    expect(best?.name).toBe('外婆家(湖滨店)');
  });

  it('空候选返回 null 且不抛错', () => {
    const { best, ranked, confident } = rankPlaceCandidates([], '外婆家', '任意地址');
    expect(best).toBeNull();
    expect(ranked).toEqual([]);
    expect(confident).toBe(true);
  });

  it('不修改传入数组（同分保持百度原始顺序）', () => {
    const input = [...candidates];
    const snapshot = input.map((c) => c.name);
    rankPlaceCandidates(input, '外婆家', '');
    expect(input.map((c) => c.name)).toEqual(snapshot);
  });
});

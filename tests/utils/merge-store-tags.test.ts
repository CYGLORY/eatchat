import { describe, expect, it } from 'vitest';
import { mergeStoreTags } from '../../miniprogram/utils/format';

describe('mergeStoreTags', () => {
  it('百度 POI 分类排在平台标签之前', () => {
    expect(mergeStoreTags(['美食', '江浙菜'], ['地道风味', '人气老店'])).toEqual([
      '美食',
      '江浙菜',
      '地道风味',
      '人气老店'
    ]);
  });

  it('平台标签为空时只返回 POI 分类', () => {
    expect(mergeStoreTags(['美食', '中餐馆'], [])).toEqual(['美食', '中餐馆']);
  });

  it('POI 分类缺失时只返回平台标签（兼容旧门店）', () => {
    expect(mergeStoreTags(undefined, ['地道风味'])).toEqual(['地道风味']);
  });

  it('两者都为空时返回空数组，供调用方隐藏标签区', () => {
    expect(mergeStoreTags(undefined, undefined)).toEqual([]);
    expect(mergeStoreTags([], [])).toEqual([]);
  });

  it('两侧重复标签只保留一次，且保留 POI 分类的位置', () => {
    expect(mergeStoreTags(['美食', '江浙菜'], ['江浙菜', '人气老店'])).toEqual([
      '美食',
      '江浙菜',
      '人气老店'
    ]);
  });

  it('忽略空白标签并去除首尾空格', () => {
    expect(mergeStoreTags([' 美食 ', '', '  '], [' 人气老店 '])).toEqual(['美食', '人气老店']);
  });

  it('不修改传入数组', () => {
    const poiTags = ['美食'];
    const platformTags = ['地道风味'];
    mergeStoreTags(poiTags, platformTags);
    expect(poiTags).toEqual(['美食']);
    expect(platformTags).toEqual(['地道风味']);
  });
});

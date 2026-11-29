import { describe, expect, it } from 'vitest';
import { bd09ToGcj02 } from '../../web-admin/src/services/coordinate-transform';

/**
 * BD-09 → GCJ-02 转换测试。
 *
 * 这层转换是必需的：门店 coordinateSystem 被硬约束为 gcj02，而百度返回 BD-09，
 * 不转换会让导航偏移约 900 米。
 *
 * 这些向量是参考实现的输出，用来锁定算法行为：一旦有人改动常量或公式，测试会失败，
 * 从而避免「悄悄换成另一个变体、偏移几十米」这类不易察觉的回归。
 */

/** 两点近似距离（米） */
function distanceMeters(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

describe('bd09ToGcj02', () => {
  it('按参考实现的输出转换（杭州西湖断桥 · 外婆家）', () => {
    const out = bd09ToGcj02(30.265763, 120.158456);
    expect(out.latitude).toBeCloseTo(30.2597961, 6);
    expect(out.longitude).toBeCloseTo(120.1519301, 6);
  });

  it('转换偏移量在国内应为数百米量级（约 900 米），而不是零', () => {
    const samples = [
      { name: '杭州', lat: 30.265763, lng: 120.158456 },
      { name: '北京', lat: 39.908722, lng: 116.397499 },
      { name: '成都', lat: 30.659462, lng: 104.065735 },
      { name: '乌鲁木齐', lat: 43.825592, lng: 87.616848 },
      { name: '三亚', lat: 18.252847, lng: 109.511909 }
    ];
    for (const s of samples) {
      const out = bd09ToGcj02(s.lat, s.lng);
      const meters = distanceMeters({ latitude: s.lat, longitude: s.lng }, out);
      expect(meters, `${s.name} 偏移量`).toBeGreaterThan(700);
      expect(meters, `${s.name} 偏移量`).toBeLessThan(1100);
    }
  });

  it('偏移方向为西南（百度坐标相对 GCJ-02 偏东北）', () => {
    const out = bd09ToGcj02(30.265763, 120.158456);
    expect(out.latitude).toBeLessThan(30.265763);
    expect(out.longitude).toBeLessThan(120.158456);
  });

  it('港澳台与境内坐标一样转换（宁可多转也不漏转，理由见实现注释）', () => {
    // 香港纬度 22.3 与深圳 22.54 相距约 30km，外接矩形无法区分，
    // 因此不额外排除港澳台；真正的防护是「只在坐标为空时兜底」+ 地址转坐标按钮
    const hk = bd09ToGcj02(22.3193, 114.1694);
    expect(distanceMeters({ latitude: 22.3193, longitude: 114.1694 }, hk)).toBeGreaterThan(700);
  });

  it('大陆边缘城市必须正常转换（收紧矩形会误伤）', () => {
    const samples = [
      { name: '三亚', lat: 18.252847, lng: 109.511909 },
      { name: '深圳', lat: 22.5431, lng: 114.0579 },
      { name: '乌鲁木齐', lat: 43.825592, lng: 87.616848 },
      { name: '哈尔滨', lat: 45.803, lng: 126.535 },
      { name: '喀什', lat: 39.4704, lng: 75.9898 }
    ];
    for (const s of samples) {
      const out = bd09ToGcj02(s.lat, s.lng);
      const meters = distanceMeters({ latitude: s.lat, longitude: s.lng }, out);
      expect(meters, `${s.name} 应被转换`).toBeGreaterThan(700);
    }
  });

  it('明确在境外的坐标原样返回', () => {
    expect(bd09ToGcj02(35.6762, 139.6503)).toEqual({ latitude: 35.6762, longitude: 139.6503 }); // 东京
    expect(bd09ToGcj02(1.3521, 103.8198)).toEqual({ latitude: 1.3521, longitude: 103.8198 }); // 新加坡
    expect(bd09ToGcj02(-33.8688, 151.2093)).toEqual({ latitude: -33.8688, longitude: 151.2093 }); // 悉尼
  });

  it('境外坐标原样返回', () => {
    const tokyo = bd09ToGcj02(35.6762, 139.6503);
    expect(tokyo).toEqual({ latitude: 35.6762, longitude: 139.6503 });
  });

  it('非法数值原样返回，不制造 NaN', () => {
    const nanLat = bd09ToGcj02(Number.NaN, 120);
    expect(Number.isNaN(nanLat.latitude)).toBe(true);
    expect(nanLat.longitude).toBe(120);

    // 单个非有限值也必须原样返回，不能只判两个都合法的情况
    const infLng = bd09ToGcj02(30, Number.POSITIVE_INFINITY);
    expect(infLng).toEqual({ latitude: 30, longitude: Number.POSITIVE_INFINITY });

    const infLat = bd09ToGcj02(Number.NEGATIVE_INFINITY, 120);
    expect(infLat).toEqual({ latitude: Number.NEGATIVE_INFINITY, longitude: 120 });
  });

  it('结果落在合法经纬度范围内', () => {
    const out = bd09ToGcj02(30.265763, 120.158456);
    expect(out.latitude).toBeGreaterThan(-90);
    expect(out.latitude).toBeLessThan(90);
    expect(out.longitude).toBeGreaterThan(-180);
    expect(out.longitude).toBeLessThan(180);
  });
});

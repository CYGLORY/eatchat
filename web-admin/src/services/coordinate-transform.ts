/**
 * 坐标系转换：BD-09（百度） → GCJ-02（国测局 / 腾讯 / wx.openLocation）。
 *
 * 为什么必需：本项目把门店坐标硬性约束为 gcj02
 *   - miniprogram/models/catalog.ts: CoordinateSystem = 'gcj02'
 *   - cloudfunctions/shared/catalog-documents.ts 只接受 'gcj02'，其余判为非法文档
 * 而百度地点接口返回的是 **BD-09**。直接存库会让 wx.openLocation 偏移约 900 米
 * （实测 BD-09 与 GCJ-02 在国内的固定偏移量级：杭州 913m、北京 889m、成都 923m、
 * 乌鲁木齐 863m、三亚 938m）——足以把图钉放到隔壁街区。
 *
 * 「地址转坐标」按钮走腾讯位置服务，返回的本来就是 GCJ-02，**不需要转换**。
 * 只有百度这条线需要。
 *
 * 纯函数、无依赖，可单独单测。
 */

/** 百度经纬度偏移常量 */
const BD_FACTOR = 0.0065;
const BD_LAT_OFFSET = 0.006;
const X_PI = (Math.PI * 3000) / 180;

export interface Coordinate {
  latitude: number;
  longitude: number;
}

/**
 * 中国大陆粗略外接矩形（纬度 18–54、经度 73–135），用于挡掉境外坐标。
 *
 * 刻意**不**额外排除港澳台，原因：
 *  1. 香港纬度 22.3 与深圳 22.54 中心仅相距约 30km，用外接矩形无法区分两者，
 *     任何「排除港澳」的矩形都会把深圳、珠海一并误伤（实测深圳落进香港框内）；
 *  2. 收紧矩形会让大陆边缘城市（三亚 18.25、乌鲁木齐 43.8/87.6）被漏转，
 *     而漏转的伤害是「百度坐标被当 gcj02 存库」，约 900 米偏差；
 *  3. 本函数只用于**自动补全的坐标兜底**（仅当坐标为空时填），
 *     港澳台门店可用「地址转坐标」拿到腾讯的精确坐标。
 * 所以宁可多转，也不要漏转。
 */
const MAINLAND_BOUNDS = {
  minLatitude: 18,
  maxLatitude: 54,
  minLongitude: 73,
  maxLongitude: 135
};

function isWithinChinaBounds(latitude: number, longitude: number): boolean {
  return (
    latitude >= MAINLAND_BOUNDS.minLatitude &&
    latitude <= MAINLAND_BOUNDS.maxLatitude &&
    longitude >= MAINLAND_BOUNDS.minLongitude &&
    longitude <= MAINLAND_BOUNDS.maxLongitude
  );
}

/**
 * BD-09 → GCJ-02。
 *
 * 百度官方文档的「坐标转换」示例算法（gcj02tobd09/bd09togcj02）。
 * 明显在境外的坐标原样返回，避免在海外/港澳台引入虚假偏移。
 */
export function bd09ToGcj02(latitude: number, longitude: number): Coordinate {
  // 非法数值原样返回，不制造 NaN
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { latitude, longitude };
  }
  if (!isWithinChinaBounds(latitude, longitude)) {
    return { latitude, longitude };
  }

  const x = longitude - BD_FACTOR;
  const y = latitude - BD_LAT_OFFSET;
  const z = Math.sqrt(x * x + y * y) - 0.00002 * Math.sin(y * X_PI);
  const theta = Math.atan2(y, x) - 0.000003 * Math.cos(x * X_PI);

  return { latitude: z * Math.sin(theta), longitude: z * Math.cos(theta) };
}

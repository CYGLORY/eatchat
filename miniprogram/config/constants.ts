export const APP_NAME = '吃点啥';
export const FAVORITES_STORAGE_KEY = 'eat-what:favorites:v1';
/** 本地关注列表（v1：只存已关注博主 ID，按关注时间倒序）。 */
export const FOLLOWS_STORAGE_KEY = 'eat-what:follows:v1';
/** TabBar 页面切回时数据免刷新的时间窗（毫秒）。超过该时长才触发 onShow 重新加载。 */
export const TAB_REFRESH_TTL_MS = 180_000;
export const DEFAULT_CITY = Object.freeze({
  name: '广州市',
  latitude: 23.1291,
  longitude: 113.2644
});

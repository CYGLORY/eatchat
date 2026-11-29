/**
 * 全局分享工具
 * - 动态分享标题
 * - 自定义封面图
 * - 支持分享到朋友圈
 */

const DEFAULT_COVER = '/assets/share-cover.png';

export interface SharePayload {
  /** 分享标题 */
  title: string;
  /** 分享路径（不含 query）；朋友圈分享可不填 */
  path?: string;
  /** 额外 query 参数 */
  query?: Record<string, string>;
  /** 自定义封面图路径（本地或网络均可） */
  imageUrl?: string;
}

/**
 * 构建分享路径
 * @example buildSharePath('/pages/store-detail/index', { id: 'xxx' })
 *   → '/pages/store-detail/index?id=xxx'
 */
export function buildSharePath(
  basePath: string,
  query: Record<string, string> = {}
): string {
  const params = new URLSearchParams(query);
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

/**
 * 构建 onShareAppMessage 返回值
 */
export function buildShareAppMessage(payload: SharePayload): { title: string; path?: string; imageUrl?: string } {
  return {
    title: payload.title,
    path: payload.path,
    imageUrl: payload.imageUrl || DEFAULT_COVER,
  };
}

/**
 * 构建 onShareTimeline 返回值（分享到朋友圈）
 */
export function buildShareTimeline(payload: SharePayload): { title: string; query?: string; imageUrl?: string } {
  const query = { ...payload.query };
  const params = new URLSearchParams(query);
  const qs = params.toString();
  return {
    title: payload.title,
    query: qs,
    imageUrl: payload.imageUrl || DEFAULT_COVER,
  };
}

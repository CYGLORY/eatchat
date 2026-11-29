export function formatPrice(cents: number | null): string {
  return cents === null ? '人均待更新' : `¥${Math.round(cents / 100)}/人`;
}

export function formatUpdatedAt(timestamp: number): string {
  const days = Math.max(0, Math.floor((Date.now() - timestamp) / 86_400_000));
  if (days === 0) return '今天更新';
  if (days === 1) return '昨天更新';
  return `${days}天前更新`;
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `约 ${Math.max(1, Math.round(meters))}m`;
  return `约 ${(meters / 1000).toFixed(1)}km`;
}

/**
 * 门店标签展示顺序：百度 POI 分类在前，平台编辑标签在后。
 * 两侧重复的标签只保留一次（保留 POI 分类那次出现的位置）。
 * 两者都为空时返回空数组，调用方据此隐藏标签区。
 */
export function mergeStoreTags(
  poiTags: readonly string[] | undefined,
  platformTags: readonly string[] | undefined
): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const tag of [...(poiTags ?? []), ...(platformTags ?? [])]) {
    const normalized = tag.trim();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    merged.push(normalized);
  }
  return merged;
}

/** 地区路径只显示最小一级：安徽省-宣城市-郎溪县 → 郎溪县；安徽省-宣城市 → 宣城市 */
export function minRegionLabel(path: string): string {
  const parts = path.split('-').map((s) => s.trim()).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : path;
}

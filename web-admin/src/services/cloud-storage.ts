import { app } from './cloudbase';

/**
 * 将 cloud:// 文件ID 批量解析为可直链访问的 HTTPS 临时链接。
 * 返回 fileID → tempFileURL 映射；解析失败的文件会被跳过（不进入结果）。
 * 供云存储图片选择器渲染缩略图使用（对齐 admin-catalog listCloudImages 返回的 cloud:// fileID）。
 */
export async function resolveCloudFileUrls(fileIds: string[]): Promise<Record<string, string>> {
  if (fileIds.length === 0) return {};
  const result = await app.getTempFileURL({ fileList: fileIds });
  const map: Record<string, string> = {};
  for (const item of result?.fileList ?? []) {
    if (item && item.fileID && item.tempFileURL) {
      map[item.fileID] = item.tempFileURL;
    }
  }
  return map;
}

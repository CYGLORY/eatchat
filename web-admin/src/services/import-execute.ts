import pLimit from 'p-limit';
import type { BloggerDraft } from '../models/blogger';
import type { ResolveImportResult } from '../models/api';
import { getBlogger, saveBlogger, saveStore } from './api';
import type { MappedRow } from './import-validate';
import { toBloggerDraft, toStoreDraft } from './import-validate';

export type ExecuteStatus = 'created' | 'updated' | 'skipped' | 'failed';

export interface ExecuteRowResult {
  rowIndex: number;
  status: ExecuteStatus;
  message?: string;
}

export interface ExecuteOptions {
  type: 'blogger' | 'store';
  rows: MappedRow[];
  resolve: ResolveImportResult;
  jobId: string;
  confirmedProduction: boolean;
  concurrency?: number;
  isCancelled?: () => boolean;
  onProgress?: (done: number, total: number) => void;
}

/**
 * 逐行执行导入：operationId = import-<jobId>-<rowIndex>-<attempt>；
 * 同 attempt 网络失败复用 operationId（幂等重放），revision 冲突换 attempt 重试一次。
 * 并发受 p-limit 约束（默认 8）。
 */
export async function executeImport(options: ExecuteOptions): Promise<ExecuteRowResult[]> {
  const concurrency = options.concurrency ?? 8;
  const limit = pLimit(concurrency);
  const resolveByIndex = new Map(options.resolve.results.map((r) => [r.rowIndex, r]));
  const results: ExecuteRowResult[] = new Array(options.rows.length);
  const now = Date.now();
  let done = 0;

  const runRow = async (row: MappedRow, index: number): Promise<void> => {
    if (options.isCancelled?.()) {
      results[index] = { rowIndex: row.rowIndex, status: 'skipped', message: '已取消' };
      done += 1;
      options.onProgress?.(done, options.rows.length);
      return;
    }
    try {
      const resolve = resolveByIndex.get(row.rowIndex);
      results[index] =
        options.type === 'blogger'
          ? await runBloggerRow(row, resolve, options.jobId, now)
          : await runStoreRow(row, resolve, options.jobId);
    } catch (err) {
      results[index] = {
        rowIndex: row.rowIndex,
        status: 'failed',
        message: err instanceof Error ? err.message : '未知错误'
      };
    } finally {
      done += 1;
      options.onProgress?.(done, options.rows.length);
    }
  };

  await Promise.all(options.rows.map((row, index) => limit(() => runRow(row, index))));
  return results;
}

async function runBloggerRow(
  row: MappedRow,
  resolve: ResolveImportResult['results'][number] | undefined,
  jobId: string,
  now: number
): Promise<ExecuteRowResult> {
  const opId = (attempt: number) => `import-${jobId}-${row.rowIndex}-${attempt}`;
  if (resolve?.exists) {
    if (resolve.nameMatches === false) {
      return { rowIndex: row.rowIndex, status: 'skipped', message: '同UID但昵称不同，为避免重复建档已跳过' };
    }
    // 已存在 → 仅更新 followerCount（先 getBlogger 取原值合并，SPEC §2 锁定）
    const draft = toBloggerDraft(row, now);
    const existing = await getBlogger(resolve.id as string);
    const merged: BloggerDraft = {
      ...existing,
      followerCount: draft.followerCount,
      followerCountUpdatedAt: now
    };
    try {
      await saveBlogger(merged, resolve.revision ?? existing.revision, opId(0));
      return { rowIndex: row.rowIndex, status: 'updated', message: `粉丝数更新为 ${merged.followerCount}` };
    } catch (err) {
      return handleBloggerConflict(err, merged, existing.revision, resolve.id as string, opId, row.rowIndex);
    }
  }
  // 不存在 → 新增（expectedRevision=0）
  const draft = toBloggerDraft(row, now);
  try {
    await saveBlogger(draft, 0, opId(0));
    return { rowIndex: row.rowIndex, status: 'created', message: '新增成功' };
  } catch (err) {
    return handleBloggerConflict(err, draft, 0, undefined, opId, row.rowIndex);
  }
}

async function handleBloggerConflict(
  err: unknown,
  draft: BloggerDraft,
  expectedRevision: number,
  id: string | undefined,
  opId: (attempt: number) => string,
  rowIndex: number
): Promise<ExecuteRowResult> {
  const isConflict = err instanceof Error && (err as { code?: string }).code === 'CONFLICT';
  if (!isConflict) throw err;
  // revision 冲突：重试一次（重取 revision + 新 attempt operationId）
  const fresh = id ? await getBlogger(id) : null;
  const merged: BloggerDraft = fresh
    ? { ...fresh, followerCount: draft.followerCount, followerCountUpdatedAt: draft.followerCountUpdatedAt }
    : draft;
  await saveBlogger(merged, fresh?.revision ?? expectedRevision, opId(1));
  return { rowIndex, status: 'updated', message: '重试后更新成功' };
}

async function runStoreRow(
  row: MappedRow,
  resolve: ResolveImportResult['results'][number] | undefined,
  jobId: string
): Promise<ExecuteRowResult> {
  const opId = (attempt: number) => `import-${jobId}-${row.rowIndex}-${attempt}`;
  if (resolve?.exists) {
    return { rowIndex: row.rowIndex, status: 'skipped', message: '同城市同名门店已存在，已跳过' };
  }
  const draft = toStoreDraft(row);
  try {
    await saveStore(draft, 0, opId(0));
    return { rowIndex: row.rowIndex, status: 'created', message: '新增成功' };
  } catch (err) {
    const isConflict = err instanceof Error && (err as { code?: string }).code === 'CONFLICT';
    if (!isConflict) throw err;
    await saveStore(draft, 0, opId(1));
    return { rowIndex: row.rowIndex, status: 'created', message: '重试后新增成功' };
  }
}

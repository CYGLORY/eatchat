import * as XLSX from 'xlsx';
import type { ImportType } from '../models/catalog';
import { fieldsOf } from './import-fields';
import type { RowPlan } from './import-validate';
import type { ExecuteRowResult } from './import-execute';

export interface ParsedFile {
  fileName: string;
  headers: string[];
  rows: string[][];
  encoding: 'utf-8' | 'gbk' | 'xlsx';
}

function decodeWithFallback(buffer: ArrayBuffer): { text: string; encoding: 'utf-8' | 'gbk' } {
  const utf8 = new TextDecoder('utf-8').decode(buffer);
  const hasReplacement = utf8.includes('\uFFFD');
  if (!hasReplacement) return { text: utf8, encoding: 'utf-8' };
  // UTF-8 解码出现乱码字符，回退 GBK（SPEC 已知坑：Excel 另存 CSV 常为 GBK）
  return { text: new TextDecoder('gbk').decode(buffer), encoding: 'gbk' };
}

function parseCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (inQuotes) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

function detectDelimiter(firstLine: string): string {
  const counts: Array<[string, number]> = [
    [',', (firstLine.match(/,/g) ?? []).length],
    [';', (firstLine.match(/;/g) ?? []).length],
    ['\t', (firstLine.match(/\t/g) ?? []).length]
  ];
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ',';
}

/** 首行是否像表头：含非纯数字的单元格即视为表头，纯数字首行（如 UID 列表）视为无表头数据 */
function firstRowLooksLikeHeader(row: string[]): boolean {
  return row.some((c) => {
    const t = c.trim();
    return t !== '' && /[^\d]/.test(t);
  });
}

/** 解析上传文件：CSV（UTF-8/GBK 兜底）与 XLSX */
export async function parseImportFile(file: File): Promise<ParsedFile> {
  const buffer = await file.arrayBuffer();
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
    const workbook = XLSX.read(buffer, { type: 'array' });
    const sheetName = workbook.SheetNames[0];
    if (!sheetName) throw new Error('文件中没有工作表');
    const sheet = workbook.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
    const rows = matrix.map((r) => r.map((c) => String(c ?? '').trim()));
    const nonEmpty = rows.filter((r) => r.some((c) => c !== ''));
    const hasHeader = nonEmpty.length > 0 && firstRowLooksLikeHeader(nonEmpty[0]);
    const headers = hasHeader ? nonEmpty[0] : nonEmpty[0]?.map((_, i) => `col${i}`) ?? [];
    const dataRows = hasHeader ? nonEmpty.slice(1) : nonEmpty;
    return { fileName: file.name, headers, rows: dataRows, encoding: 'xlsx' };
  }
  if (!name.endsWith('.csv') && !name.endsWith('.txt')) {
    throw new Error('仅支持 .csv / .xlsx / .xls 文件');
  }
  const { text, encoding } = decodeWithFallback(buffer);
  const lines = text.split('\n').map((l) => l.trimEnd());
  const delimiter = detectDelimiter(lines.find((l) => l.trim() !== '') ?? '');
  const matrix = parseCsv(text, delimiter);
  if (matrix.length === 0) throw new Error('文件为空，请重新上传');
  const hasHeader = firstRowLooksLikeHeader(matrix[0]);
  const headers = hasHeader ? matrix[0] : matrix[0]?.map((_, i) => `col${i}`) ?? [];
  const dataRows = hasHeader ? matrix.slice(1) : matrix;
  return { fileName: file.name, headers, rows: dataRows, encoding };
}

/** 生成导入模板 CSV（UTF-8 BOM，含表头与示例行） */
export function buildTemplateBlob(type: ImportType): Blob {
  const fields = fieldsOf(type);
  const header = fields.map((f) => f.label).join(',');
  const example = fields
    .map((f) => {
      if (f.key === 'name') return type === 'blogger' ? '示例博主' : '示例门店';
      if (f.key === 'platformAccountId') return '618530';
      if (f.key === 'followerCount') return '120000';
      if (f.key === 'cityName') return '北京市-朝阳区';
      if (f.key === 'averagePriceCents') return '80';
      if (f.key === 'isLocalSpecialty') return '是';
      if (f.key === 'regions') return '北京市-朝阳区、广东省-广州市-天河区';
      if (f.key === 'tags') return '地道风味、人气老店';
      if (f.key === 'category') return '美食';
      if (f.key === 'address') return '北京市朝阳区建国路 88 号';
      return '';
    })
    .join(',');
  const content = `\uFEFF${header}\n${example}\n`;
  return new Blob([content], { type: 'text/csv;charset=utf-8' });
}

function escapeCsvCell(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/**
 * 下载失败行 CSV（含 __error 列），供修正后重新导入（SPEC AC-09）
 */
export function downloadFailureCsv(
  file: ParsedFile,
  type: ImportType,
  plans: RowPlan[],
  results: ExecuteRowResult[]
): void {
  const failByIndex = new Map(
    results.filter((r) => r.status === 'failed').map((r) => [r.rowIndex, r.message ?? '导入失败'])
  );
  plans.forEach((p) => {
    if (p.action === 'fail') failByIndex.set(p.rowIndex, p.message ?? '校验失败');
  });
  const rows = file.rows.filter((_, i) => failByIndex.has(i));
  if (rows.length === 0) return;
  const header = [...file.headers, '__error'];
  const lines = [header.map(escapeCsvCell).join(',')];
  rows.forEach((row, i) => {
    lines.push([...row.map(escapeCsvCell), escapeCsvCell(failByIndex.get(i) ?? '')].join(','));
  });
  const blob = new Blob([`\uFEFF${lines.join('\n')}\n`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${type === 'blogger' ? '博主' : '门店'}导入失败行.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

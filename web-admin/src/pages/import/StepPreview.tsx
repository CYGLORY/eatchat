import { Alert, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { ParsedFile } from '../../services/import';

interface StepPreviewProps {
  file: ParsedFile;
}

/** Step 2 解析预览：表头 + 前 50 行只读表格 + 统计（page-prompts §8 Step2） */
export default function StepPreview({ file }: StepPreviewProps) {
  const previewRows = file.rows.slice(0, 50);

  const columns: ColumnsType = file.headers.map((h, idx) => ({
    title: (
      <span>
        {h || `列${idx + 1}`}
        <Tag style={{ marginLeft: 6 }} color="default">
          {inferType(file.rows, idx)}
        </Tag>
      </span>
    ),
    dataIndex: idx,
    key: idx,
    ellipsis: true
  }));

  const dataSource = previewRows.map((row, i) => {
    const record: Record<string, unknown> = { key: i };
    row.forEach((cell, idx) => {
      record[idx] = cell;
    });
    return record;
  });

  return (
    <div>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        message={`文件 ${file.fileName}，共 ${file.rows.length} 行数据、${file.headers.length} 列，编码：${
          file.encoding === 'xlsx' ? 'Excel' : file.encoding === 'gbk' ? 'GBK（已自动转码）' : 'UTF-8'
        }`}
      />
      <Typography.Paragraph type="secondary" style={{ fontSize: 13, marginBottom: 12 }}>
        仅展示前 {previewRows.length} 行预览
      </Typography.Paragraph>
      <Table
        columns={columns}
        dataSource={dataSource}
        pagination={false}
        size="small"
        scroll={{ x: 'max-content' }}
        locale={{ emptyText: '解析结果为空，请使用模板填写后再上传' }}
      />
    </div>
  );
}

function inferType(rows: string[][], col: number): '文本' | '数字' | '日期' {
  const sample = rows.slice(0, 20).map((r) => r[col]).filter((c) => c !== '');
  if (sample.length === 0) return '文本';
  if (sample.every((c) => /^\d+([.,]\d+)?$/.test(c))) return '数字';
  if (sample.every((c) => !Number.isNaN(Date.parse(c)))) return '日期';
  return '文本';
}

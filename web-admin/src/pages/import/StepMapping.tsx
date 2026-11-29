import { Alert, Select, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { ImportType } from '../../models/catalog';
import { fieldsOf } from '../../services/import';
import type { FieldDef } from '../../services/import';

interface StepMappingProps {
  entityType: ImportType;
  headers: string[];
  mapping: Record<string, number>;
  onMappingChange: (fieldKey: string, col: number | undefined) => void;
}

interface MappingRow {
  field: FieldDef;
  mapped: boolean;
}

/** Step 3 列映射：CSV 列名 → 目标字段 Select（page-prompts §8 Step3） */
export default function StepMapping({ entityType, headers, mapping, onMappingChange }: StepMappingProps) {
  const rows: MappingRow[] = fieldsOf(entityType).map((f) => ({
    field: f,
    mapped: mapping[f.key] !== undefined
  }));
  const missingRequired = rows.filter((r) => r.field.required && !r.mapped);

  const columns: ColumnsType<MappingRow> = [
    {
      title: '目标字段',
      dataIndex: ['field', 'key'],
      width: 220,
      render: (_, row) => (
        <span>
          {row.field.label}
          {row.field.required ? (
            <Tag color="error" style={{ marginLeft: 6 }}>必填</Tag>
          ) : null}
        </span>
      )
    },
    {
      title: '文件列',
      dataIndex: 'mapped',
      render: (_, row) => (
        <Select
          style={{ width: 280 }}
          allowClear
          placeholder="选择文件列"
          value={mapping[row.field.key]}
          onChange={(v) => onMappingChange(row.field.key, v)}
          options={headers.map((h, i) => ({ value: i, label: h || `列${i + 1}` }))}
        />
      )
    },
    {
      title: '说明',
      dataIndex: ['field', 'hint'],
      width: 260,
      render: (hint?: string) => <span style={{ fontSize: 13, color: 'var(--color-meta)' }}>{hint ?? ''}</span>
    }
  ];

  return (
    <div>
      {missingRequired.length > 0 ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message={`必填字段未映射：${missingRequired.map((r) => r.field.label).join('、')}`}
        />
      ) : (
        <Alert type="success" showIcon style={{ marginBottom: 16 }} message="所有必填字段已映射" />
      )}
      <Table<MappingRow>
        columns={columns}
        dataSource={rows}
        rowKey={(r) => r.field.key}
        pagination={false}
        size="small"
      />
    </div>
  );
}

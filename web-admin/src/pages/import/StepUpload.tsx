import { Button, Segmented, Space, Typography, Upload } from 'antd';
import { DownloadOutlined, InboxOutlined } from '@ant-design/icons';
import type { ImportType } from '../../models/catalog';
import { buildTemplateBlob } from '../../services/import';

interface StepUploadProps {
  entityType: ImportType;
  onTypeChange: (t: ImportType) => void;
  onFile: (file: File) => void;
  parsing: boolean;
}

/** Step 1 上传：实体类型选择 + 拖拽区 + 模板下载（page-prompts §8 Step1） */
export default function StepUpload({ entityType, onTypeChange, onFile, parsing }: StepUploadProps) {
  const downloadTemplate = () => {
    const blob = buildTemplateBlob(entityType);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = entityType === 'blogger' ? '博主导入模板.csv' : '门店导入模板.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <Typography.Text strong>导入类型</Typography.Text>
        <div style={{ marginTop: 8 }}>
          <Segmented
            options={[
              { value: 'blogger', label: '博主' },
              { value: 'store', label: '门店' }
            ]}
            value={entityType}
            onChange={(v) => onTypeChange(v as ImportType)}
          />
        </div>
      </div>

      <Upload.Dragger
        accept=".csv,.xlsx,.xls"
        disabled={parsing}
        showUploadList={false}
        beforeUpload={(file) => {
          onFile(file);
          return false;
        }}
      >
        <p style={{ fontSize: 48, color: 'var(--color-primary)', marginBottom: 8 }}>
          <InboxOutlined />
        </p>
        <p style={{ fontSize: 15, color: 'var(--color-fg)' }}>点击或拖拽文件到此处</p>
        <p style={{ fontSize: 13, color: 'var(--color-muted)' }}>
          支持 CSV / Excel，单次 ≤2000 行、≤10MB；CSV 兼容 UTF-8 与 GBK
        </p>
      </Upload.Dragger>

      <div style={{ marginTop: 12, textAlign: 'right' }}>
        <Space>
          <Button type="link" icon={<DownloadOutlined />} onClick={downloadTemplate}>
            下载{entityType === 'blogger' ? '博主' : '门店'}导入模板
          </Button>
        </Space>
      </div>
    </div>
  );
}

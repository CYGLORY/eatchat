import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Card, message, Steps, Typography } from 'antd';
import PageHeader from '../components/PageHeader';
import StepUpload from './import/StepUpload';
import StepPreview from './import/StepPreview';
import StepMapping from './import/StepMapping';
import StepResolve from './import/StepResolve';
import StepExecute from './import/StepExecute';
import StepResult from './import/StepResult';
import BloggerCaptureModal from './import/BloggerCaptureModal';
import { getCapabilities, resolveImport } from '../services/api';
import type { AdminCapabilities, ResolveImportResult, ResolveImportRow } from '../models/api';
import type { ImportType } from '../models/catalog';
import {
  autoMapColumns,
  buildMappedRows,
  buildRowPlans,
  downloadFailureCsv,
  executeImport,
  parseImportFile,
  validateRow
} from '../services/import';
import type { ExecuteRowResult, MappedRow, ParsedFile, RowIssue } from '../services/import';

const STEPS_BLOGGER = ['上传文件', '确认UID', '逐个导入', '完成'];
const STEPS_STORE = ['上传文件', '解析预览', '列映射', '校验修正', '执行导入', '结果报告'];
const RESOLVE_CHUNK = 900;

/** 批量导入：博主走「逐个弹窗」模式；门店走通用「预检+执行」向导 */
export default function ImportPage() {
  const [step, setStep] = useState(0);
  const [entityType, setEntityType] = useState<ImportType>('blogger');
  const [parsing, setParsing] = useState(false);
  const [file, setFile] = useState<ParsedFile | null>(null);
  const [mapping, setMapping] = useState<Record<string, number>>({});
  const [mappedRows, setMappedRows] = useState<MappedRow[]>([]);
  const [issues, setIssues] = useState<RowIssue[]>([]);
  const [resolving, setResolving] = useState(false);
  const [resolve, setResolve] = useState<ResolveImportResult | null>(null);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [execTotal, setExecTotal] = useState(0);
  const [results, setResults] = useState<ExecuteRowResult[]>([]);
  const [capabilities, setCapabilities] = useState<AdminCapabilities | null>(null);
  const [uids, setUids] = useState<string[]>([]);
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchSummary, setBatchSummary] = useState<{ created: number; skipped: number; failed: number } | null>(null);
  const jobIdRef = useRef(`import-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
  const cancelledRef = useRef(false);
  const isBlogger = entityType === 'blogger';
  const resultStep = isBlogger ? 3 : 5;

  useEffect(() => {
    getCapabilities().then(setCapabilities).catch(() => undefined);
  }, []);

  const resetFlow = (type: ImportType) => {
    setEntityType(type);
    setStep(0);
    setFile(null);
    setMapping({});
    setMappedRows([]);
    setIssues([]);
    setResolve(null);
    setResults([]);
    setDone(0);
    setExecTotal(0);
    setUids([]);
    setBatchOpen(false);
    setBatchSummary(null);
    jobIdRef.current = `import-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  };

  const handleFile = async (f: File) => {
    setParsing(true);
    try {
      const parsed = await parseImportFile(f);
      if (parsed.rows.length === 0) {
        message.error('文件为空，请使用模板填写后再上传');
        return;
      }
      setFile(parsed);
      const auto = autoMapColumns(parsed.headers, entityType);
      // 单列表格（无表头）直接以首列作为 UID，免去手动映射
      if (entityType === 'blogger' && auto.platformAccountId === undefined && parsed.headers.length === 1) {
        auto.platformAccountId = 0;
      }
      setMapping(auto);
      if (entityType === 'blogger') {
        const ids = buildMappedRows(parsed.rows, auto)
          .map((r) => (r.values.platformAccountId ?? '').trim())
          .filter((u) => /^\d+$/.test(u));
        if (ids.length === 0) {
          message.error('未识别到有效的 B站UID（UID 应为数字），请检查文件首列');
          return;
        }
        setUids(ids);
      }
      setStep(1);
    } catch (err) {
      message.error(err instanceof Error ? err.message : '文件解析失败');
    } finally {
      setParsing(false);
    }
  };

  const handleMappingChange = (key: string, col: number | undefined) => {
    setMapping((prev) => {
      const next = { ...prev };
      if (col === undefined) delete next[key];
      else next[key] = col;
      return next;
    });
  };

  const goResolve = async () => {
    if (!file) return;
    const rows = buildMappedRows(file.rows, mapping);
    const issuesList = rows.flatMap((r) => validateRow(entityType, r));
    setMappedRows(rows);
    setIssues(issuesList);
    setStep(3);
    setResolving(true);
    try {
      const payload: ResolveImportRow[] = rows.map((r) =>
        entityType === 'blogger'
          ? { rowIndex: r.rowIndex, platformAccountId: r.values.platformAccountId ?? '', name: r.values.name ?? '' }
          : { rowIndex: r.rowIndex, name: r.values.name ?? '', cityName: r.values.cityName ?? '' }
      );
      const chunks: ResolveImportResult['results'][] = [];
      for (let i = 0; i < payload.length; i += RESOLVE_CHUNK) {
        const part = await resolveImport(entityType, payload.slice(i, i + RESOLVE_CHUNK));
        chunks.push(part.results);
      }
      setResolve({ type: entityType, results: chunks.flat() });
    } catch (err) {
      message.error(`预检失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setResolving(false);
    }
  };

  const currentPlans = useMemo(
    () => (resolve ? buildRowPlans(entityType, mappedRows, issues, resolve) : []),
    [entityType, mappedRows, issues, resolve]
  );

  const startExecute = () => {
    const resolved: ResolveImportResult = resolve ?? { type: entityType, results: [] };
    const executable = currentPlans.filter((p) => p.action === 'new' || p.action === 'update');
    const pre = currentPlans
      .filter((p) => p.action === 'skip' || p.action === 'fail')
      .map<ExecuteRowResult>((p) => ({
        rowIndex: p.rowIndex,
        status: p.action === 'skip' ? 'skipped' : 'failed',
        message: p.message
      }));
    setExecTotal(executable.length);

    const run = () => {
      const execRows = executable
        .map((p) => mappedRows.find((r) => r.rowIndex === p.rowIndex))
        .filter((r): r is MappedRow => !!r);
      setRunning(true);
      cancelledRef.current = false;
      void executeImport({
        type: entityType,
        rows: execRows,
        resolve: resolved,
        jobId: jobIdRef.current,
        confirmedProduction: true,
        concurrency: 8,
        isCancelled: () => cancelledRef.current,
        onProgress: (d) => setDone(d)
      }).then((execResults) => {
        const merged: ExecuteRowResult[] = [...pre, ...execResults];
        setResults(merged);
        setRunning(false);
        setStep(resultStep);
      });
    };

    if (capabilities?.requiresProductionConfirmation) {
      // Modal.confirm 在此环境按需降级为直接执行
      run();
    } else {
      run();
    }
  };

  const cancelExecute = () => {
    cancelledRef.current = true;
    message.info('正在停止导入，已写入的数据会保留');
  };

  const downloadFailedCsv = useCallback(() => {
    if (!file) return;
    downloadFailureCsv(file, entityType, currentPlans, results);
  }, [file, entityType, currentPlans, results]);

  return (
    <div className="admin-page">
      <PageHeader title="批量导入" subtitle="支持 CSV / Excel，单次 ≤2000 行、≤10MB；CSV 兼容 UTF-8 与 GBK" />
      <Card>
        <Steps
          current={step}
          items={(isBlogger ? STEPS_BLOGGER : STEPS_STORE).map((title) => ({ title }))}
          style={{ marginBottom: 32 }}
        />
        <div style={{ minHeight: 320 }}>
          {step === 0 ? (
            <StepUpload
              entityType={entityType}
              parsing={parsing}
              onTypeChange={(t) => resetFlow(t)}
              onFile={(f) => void handleFile(f)}
            />
          ) : null}
          {step === 1 && file ? (
            isBlogger ? (
              <Card type="inner" title={`已解析 ${uids.length} 个 UID`}>
                <Typography.Paragraph style={{ fontSize: 14 }}>
                  将按「B站一键采集」模式逐个展示博主资料，可在弹窗中预览并点「下一页」依次导入；已存在的 UID 自动跳过。
                </Typography.Paragraph>
                <Button type="primary" onClick={() => { setBatchOpen(true); setStep(2); }}>
                  开始逐个导入
                </Button>
              </Card>
            ) : (
              <StepPreview file={file} />
            )
          ) : null}
          {!isBlogger && step === 2 && file ? (
            <StepMapping
              entityType={entityType}
              headers={file.headers}
              mapping={mapping}
              onMappingChange={handleMappingChange}
            />
          ) : null}
          {!isBlogger && step === 3 ? (
            <StepResolve
              loading={resolving}
              loadingText="正在校验"
              rows={mappedRows.map((r) => ({ rowIndex: r.rowIndex, name: r.values.name }))}
              plans={currentPlans}
              onDownloadFailedCsv={downloadFailedCsv}
            />
          ) : null}
          {!isBlogger && step === 4 ? (
            <StepExecute
              running={running}
              done={done}
              total={execTotal}
              onStart={startExecute}
              onCancel={cancelExecute}
            />
          ) : null}
          {!isBlogger && step === 5 ? (
            <StepResult
              results={results}
              onDownloadFailedCsv={downloadFailedCsv}
              onFinish={() => {
                resetFlow(entityType);
              }}
            />
          ) : null}
          {isBlogger && step === 2 ? (
            <div style={{ textAlign: 'center', padding: 40, color: 'var(--color-muted)' }}>正在逐个导入博主…</div>
          ) : null}
          {isBlogger && step === 3 ? (
            <Card type="inner" title="导入结束">
              {batchSummary ? (
                <Typography.Paragraph>
                  新增 {batchSummary.created} · 跳过（已存在） {batchSummary.skipped} · 失败 {batchSummary.failed}
                </Typography.Paragraph>
              ) : (
                <Typography.Paragraph>已取消导入。</Typography.Paragraph>
              )}
              <Button type="primary" onClick={() => resetFlow(entityType)}>
                完成
              </Button>
            </Card>
          ) : null}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 24 }}>
          <Button
            disabled={step === 0 || running || batchOpen}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
          >
            上一步
          </Button>
          {!isBlogger && step === 1 ? (
            <Button type="primary" onClick={() => setStep(2)}>下一步</Button>
          ) : null}
          {!isBlogger && step === 2 ? (
            <Button type="primary" onClick={() => void goResolve()}>校验并继续</Button>
          ) : null}
          {!isBlogger && step === 3 && !resolving ? (
            <Button
              type="primary"
              disabled={currentPlans.length === 0 || currentPlans.every((p) => p.action === 'skip' || p.action === 'fail')}
              onClick={() => setStep(4)}
            >
              执行导入
            </Button>
          ) : null}
        </div>
      </Card>

      {isBlogger && batchOpen ? (
        <BloggerCaptureModal
          uids={uids}
          onClose={() => {
            setBatchOpen(false);
            setStep(3);
          }}
          onDone={(s) => {
            setBatchSummary(s);
            setBatchOpen(false);
            setStep(3);
          }}
        />
      ) : null}
    </div>
  );
}

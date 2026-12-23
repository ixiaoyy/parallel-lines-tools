import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography
} from '@mui/material';
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { buildTable, cellText, runOperation } from './localOperations';
import type {
  DataSheet,
  LocalWorkbook,
  OperationOptions,
  OperationResult,
  PlainCell,
  TableData
} from './localProcessingModel';
import { createWorkbookClient } from './localWorkbookClient';

type OperationKind = OperationOptions['kind'];

interface ExcelLocalProcessorProps {
  suggestedOperation?: OperationKind;
}

const OPERATION_TITLES: Record<OperationKind, { zh: string; en: string }> = {
  clean: { zh: '清理空格与空行', en: 'Trim spaces & blank rows' },
  dedupe: { zh: '按列去重', en: 'Deduplicate by columns' },
  sum: { zh: '单条件求和', en: 'Conditional sum' },
  count: { zh: '单条件计数', en: 'Conditional count' }
};

function makeSample(): LocalWorkbook {
  return {
    sourceName: '示例数据',
    sheets: [
      {
        name: '办公明细',
        warnings: [],
        rows: [
          ['工号', '姓名', '部门', '金额', '日期'],
          ['001', ' 张三 ', '行政', '0.10', { date: '2026-10-01' }],
          ['002', '李四', '财务', 0.2, { date: '2026-10-02' }],
          ['001', '张三', '行政', '0.20', { date: '2026-10-03' }],
          [null, null, null, null, null],
          ['003', ' 王五 ', '行政', null, { date: '2026-10-04' }]
        ]
      }
    ]
  };
}

function columnLetter(index: number): string {
  let value = index + 1;
  let label = '';
  while (value > 0) {
    value -= 1;
    label = String.fromCharCode(65 + (value % 26)) + label;
    value = Math.floor(value / 26);
  }
  return label;
}

function firstHeaderRow(sheet: DataSheet): number {
  const index = sheet.rows.findIndex((row) =>
    row.some(
      (cell) => cell !== null && (typeof cell !== 'string' || cell.trim() !== '')
    )
  );
  return index < 0 ? 0 : index + 1;
}

function readableError(cause: unknown): string {
  return cause instanceof Error ? cause.message : '处理未完成，请重试。';
}

function displayCell(value: PlainCell | undefined): string {
  return value === undefined ? '' : cellText(value);
}

export default function ExcelLocalProcessor({
  suggestedOperation = 'clean'
}: ExcelLocalProcessorProps) {
  const { i18n } = useTranslation('translation');
  const zh = (i18n.resolvedLanguage ?? i18n.language ?? 'zh').startsWith('zh');
  const msg = (cn: string, en: string) => (zh ? cn : en);

  const clientRef = useRef<ReturnType<typeof createWorkbookClient> | null>(null);
  if (!clientRef.current) clientRef.current = createWorkbookClient();

  const [workbook, setWorkbook] = useState<LocalWorkbook | null>(() => makeSample());
  const [sourceMode, setSourceMode] = useState<'sample' | 'file'>('sample');
  const [sheetName, setSheetName] = useState('办公明细');
  const [headerRow, setHeaderRow] = useState(1);
  const [kind, setKind] = useState<OperationKind>(suggestedOperation);
  const [cleanColumn, setCleanColumn] = useState(-1);
  const [removeBlankRows, setRemoveBlankRows] = useState(true);
  const [dedupeColumns, setDedupeColumns] = useState<number[]>([0]);
  const [conditionColumn, setConditionColumn] = useState(2);
  const [conditionValue, setConditionValue] = useState('行政');
  const [valueColumn, setValueColumn] = useState(3);
  const [result, setResult] = useState<OperationResult | null>(null);
  const [isReading, setIsReading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState('');
  const [downloadMessage, setDownloadMessage] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const ioGenerationRef = useRef(0);
  const objectUrlsRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    setKind(suggestedOperation);
    setResult(null);
    setError('');
    setDownloadMessage('');
  }, [suggestedOperation]);

  function releaseDownloads() {
    objectUrlsRef.current.forEach((timer, url) => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
    });
    objectUrlsRef.current.clear();
  }

  function cancelIo() {
    ioGenerationRef.current += 1;
    clientRef.current?.cancel();
    setIsReading(false);
    setIsExporting(false);
  }

  useEffect(() => {
    const client = clientRef.current;
    return () => {
      ioGenerationRef.current += 1;
      client?.dispose();
      releaseDownloads();
    };
  }, []);

  const activeSheet = useMemo(
    () => workbook?.sheets.find((sheet) => sheet.name === sheetName),
    [sheetName, workbook]
  );

  const blockedSheets = useMemo(
    () => workbook?.sheets.filter((sheet) => sheet.blockedReason) ?? [],
    [workbook]
  );

  const tableState = useMemo<{ table: TableData | null; error: string }>(() => {
    if (!activeSheet || activeSheet.blockedReason) return { table: null, error: '' };
    try {
      return { table: buildTable(activeSheet, headerRow), error: '' };
    } catch (cause) {
      return { table: null, error: readableError(cause) };
    }
  }, [activeSheet, headerRow]);

  const originalTable = tableState.table;

  const columnOptions = useMemo(
    () =>
      Array.from({ length: originalTable?.columnCount ?? 0 }, (_, index) => {
        const header = originalTable?.headers?.[index];
        const title =
          header === undefined
            ? msg('无表头', 'No header')
            : cellText(header).trim().slice(0, 40) || msg('无标题', 'Untitled');
        return { index, label: `${columnLetter(index)} · ${title}` };
      }),
    [msg, originalTable]
  );

  const originalPreview = useMemo(
    () => originalTable?.rows.slice(0, 20) ?? [],
    [originalTable]
  );
  const resultPreview = useMemo(
    () => result?.rows.slice(0, 20) ?? [],
    [result]
  );

  const canProcess = Boolean(
    originalTable && !isReading && (kind !== 'dedupe' || dedupeColumns.length > 0)
  );

  const canDownload = Boolean(
    result &&
      !result.issues.length &&
      ((result.kind !== 'sum' && result.kind !== 'count') || result.aggregate) &&
      !isReading &&
      !isExporting
  );

  function invalidateResult() {
    if (isExporting) cancelIo();
    setResult(null);
    setError('');
    setDownloadMessage('');
  }

  function applySheetDefaults(sheet: DataSheet, mode: 'sample' | 'file') {
    setSheetName(sheet.name);
    setHeaderRow(firstHeaderRow(sheet));
    setCleanColumn(-1);
    setRemoveBlankRows(true);
    setDedupeColumns([0]);
    const width = sheet.rows.reduce((max, row) => Math.max(max, row.length), 0);
    setConditionColumn(mode === 'sample' ? 2 : 0);
    setValueColumn(mode === 'sample' ? 3 : Math.min(1, Math.max(0, width - 1)));
    setConditionValue(mode === 'sample' ? '行政' : '');
    setResult(null);
    setError('');
    setDownloadMessage('');
  }

  function chooseSheet(name: string) {
    const sheet = workbook?.sheets.find((item) => item.name === name);
    if (!sheet || sheet.blockedReason) return;
    cancelIo();
    applySheetDefaults(sheet, sourceMode);
  }

  function useSample() {
    cancelIo();
    releaseDownloads();
    const sample = makeSample();
    setWorkbook(sample);
    setSourceMode('sample');
    applySheetDefaults(sample.sheets[0]!, 'sample');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function resetAll() {
    useSample();
    setKind(suggestedOperation);
  }

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !clientRef.current) return;
    event.target.value = '';
    cancelIo();
    releaseDownloads();
    const ownGeneration = ioGenerationRef.current;
    setResult(null);
    setError('');
    setDownloadMessage('');
    setWorkbook(null);
    setSourceMode('file');

    if (!/\.xlsx$/i.test(file.name)) {
      setError(msg('目前只支持 .xlsx 文件，请在 Excel 中另存为此格式。', 'Only .xlsx files are supported.'));
      return;
    }
    if (file.size === 0 || file.size > 5 * 1024 * 1024) {
      setError(
        file.size === 0
          ? msg('文件为空，请重新选择。', 'File is empty.')
          : msg('文件超过 5 MB，请缩小后再试。', 'File exceeds 5 MB limit.')
      );
      return;
    }

    setIsReading(true);
    try {
      const next = await clientRef.current.read(file);
      if (ownGeneration !== ioGenerationRef.current) return;
      setWorkbook(next);
      const firstUsable = next.sheets.find((sheet) => !sheet.blockedReason);
      if (firstUsable) {
        applySheetDefaults(firstUsable, 'file');
      } else {
        setSheetName('');
        setError(msg('此文件没有可处理的工作表。请查看下方原因。', 'No usable sheets in this workbook.'));
      }
    } catch (cause) {
      if (ownGeneration === ioGenerationRef.current) setError(readableError(cause));
    } finally {
      if (ownGeneration === ioGenerationRef.current) setIsReading(false);
    }
  }

  function processData() {
    if (!canProcess || !originalTable) return;
    invalidateResult();
    let options: OperationOptions;
    if (kind === 'clean') {
      options = {
        kind: 'clean',
        columns:
          cleanColumn === -1
            ? columnOptions.map((column) => column.index)
            : [cleanColumn],
        removeBlankRows
      };
    } else if (kind === 'dedupe') {
      options = { kind: 'dedupe', columns: [...dedupeColumns] };
    } else if (kind === 'sum') {
      options = {
        kind: 'sum',
        conditionColumn,
        equals: conditionValue,
        valueColumn
      };
    } else {
      options = {
        kind: 'count',
        conditionColumn,
        equals: conditionValue
      };
    }
    try {
      setResult(runOperation(originalTable, options));
    } catch (cause) {
      setError(readableError(cause));
    }
  }

  async function downloadResult() {
    if (!canDownload || !result || !activeSheet || !clientRef.current) return;
    cancelIo();
    const ownGeneration = ioGenerationRef.current;
    const baseName =
      (workbook?.sourceName ?? '表格')
        .replace(/\.xlsx$/i, '')
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
        .slice(0, 60) || '表格';
    setIsExporting(true);
    setError('');
    setDownloadMessage('');
    try {
      const buffer = await clientRef.current.write(result, activeSheet.name);
      if (ownGeneration !== ioGenerationRef.current) return;
      const url = URL.createObjectURL(
        new Blob([buffer], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        })
      );
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${baseName}-${OPERATION_TITLES[result.kind].zh}-结果.xlsx`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      objectUrlsRef.current.set(
        url,
        setTimeout(() => {
          URL.revokeObjectURL(url);
          objectUrlsRef.current.delete(url);
        }, 30_000)
      );
      setDownloadMessage(msg('结果文件已生成，原文件不会被覆盖。', 'Result workbook generated without overwriting the original.'));
    } catch (cause) {
      if (ownGeneration === ioGenerationRef.current) setError(readableError(cause));
    } finally {
      if (ownGeneration === ioGenerationRef.current) setIsExporting(false);
    }
  }

  function toggleDedupeColumn(index: number) {
    invalidateResult();
    setDedupeColumns((prev) =>
      prev.includes(index) ? prev.filter((item) => item !== index) : [...prev, index]
    );
  }

  return (
    <Stack id="excel-local-workbook" spacing={2.5} component="section" aria-labelledby="excel-local-title">
      <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
        <Box>
          <Typography id="excel-local-title" component="h3" variant="h6">
            {msg('用自己的表格试一试 (.xlsx)', 'Process your own .xlsx workbook')}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {msg(
              '文件仅在当前浏览器处理，不上传。离开页面或重置后清除。',
              'Files stay in this browser and are never uploaded.'
            )}
          </Typography>
        </Box>
        <Button size="small" variant="outlined" onClick={resetAll}>
          {msg('重置', 'Reset')}
        </Button>
      </Stack>

      {/* Step 1: Source */}
      <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
        <Stack spacing={1.5}>
          <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
            <Typography variant="subtitle2" fontWeight={700}>
              1. {msg('选择数据', 'Choose data')}
            </Typography>
            <Button
              size="small"
              variant={sourceMode === 'sample' ? 'contained' : 'outlined'}
              onClick={useSample}
            >
              {msg('使用示例数据', 'Use sample data')}
            </Button>
          </Stack>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }}>
            <Button
              variant="outlined"
              component="label"
              disabled={isReading}
            >
              {msg('选择本地 .xlsx 文件（最大 5 MB）', 'Choose local .xlsx (max 5 MB)')}
              <input
                ref={fileInputRef}
                id="excel-local-file"
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                hidden
                onChange={(event) => void readFile(event)}
              />
            </Button>
            {workbook && (
              <Typography variant="body2">
                {msg('当前数据：', 'Current source: ')}
                <strong>{workbook.sourceName}</strong>
              </Typography>
            )}
          </Stack>

          {isReading && (
            <Alert severity="info">{msg('正在读取文件…可以选择其他文件或重置。', 'Reading workbook…')}</Alert>
          )}
          {error && <Alert severity="error">{error}</Alert>}

          {blockedSheets.length > 0 && (
            <Alert severity="warning">
              {blockedSheets.map((sheet) => (
                <div key={sheet.name}>
                  <strong>{sheet.name}</strong>：{sheet.blockedReason}
                </div>
              ))}
            </Alert>
          )}
        </Stack>
      </Paper>

      {/* Step 2: Settings */}
      {workbook && activeSheet && !activeSheet.blockedReason && (
        <>
          <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
            <Stack spacing={2}>
              <Typography variant="subtitle2" fontWeight={700}>
                2. {msg('设置操作', 'Configure operation')}
              </Typography>

              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <FormControl size="small" sx={{ minWidth: 180 }}>
                  <InputLabel id="excel-sheet-label">{msg('工作表', 'Sheet')}</InputLabel>
                  <Select
                    labelId="excel-sheet-label"
                    value={sheetName}
                    label={msg('工作表', 'Sheet')}
                    disabled={isReading}
                    onChange={(event) => chooseSheet(String(event.target.value))}
                  >
                    {workbook.sheets.map((sheet) => (
                      <MenuItem
                        key={sheet.name}
                        value={sheet.name}
                        disabled={Boolean(sheet.blockedReason)}
                      >
                        {sheet.name}
                        {sheet.blockedReason ? msg('（不支持）', ' (unsupported)') : ''}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>

                <TextField
                  size="small"
                  type="number"
                  label={msg('表头行号（无表头填 0）', 'Header row (0 = none)')}
                  value={headerRow}
                  disabled={isReading}
                  inputProps={{ min: 0, max: activeSheet.rows.length, step: 1 }}
                  onChange={(event) => {
                    invalidateResult();
                    setHeaderRow(Number(event.target.value));
                  }}
                  sx={{ width: 200 }}
                />

                <FormControl size="small" sx={{ minWidth: 200 }}>
                  <InputLabel id="excel-op-label">{msg('处理方式', 'Operation')}</InputLabel>
                  <Select
                    labelId="excel-op-label"
                    value={kind}
                    label={msg('处理方式', 'Operation')}
                    disabled={isReading}
                    onChange={(event) => {
                      invalidateResult();
                      setKind(event.target.value as OperationKind);
                    }}
                  >
                    {(['clean', 'dedupe', 'sum', 'count'] as const).map((op) => (
                      <MenuItem key={op} value={op}>
                        {zh ? OPERATION_TITLES[op].zh : OPERATION_TITLES[op].en}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              </Stack>

              {tableState.error && <Alert severity="error">{tableState.error}</Alert>}

              {kind === 'clean' && (
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ sm: 'center' }}>
                  <FormControl size="small" sx={{ minWidth: 220 }}>
                    <InputLabel id="excel-clean-col-label">{msg('清理哪些列', 'Columns to trim')}</InputLabel>
                    <Select
                      labelId="excel-clean-col-label"
                      value={cleanColumn}
                      label={msg('清理哪些列', 'Columns to trim')}
                      onChange={(event) => {
                        invalidateResult();
                        setCleanColumn(Number(event.target.value));
                      }}
                    >
                      <MenuItem value={-1}>{msg('全部列中的文本', 'All text columns')}</MenuItem>
                      {columnOptions.map((col) => (
                        <MenuItem key={col.index} value={col.index}>
                          {col.label}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  <FormControlLabel
                    control={
                      <Checkbox
                        checked={removeBlankRows}
                        onChange={(_, checked) => {
                          invalidateResult();
                          setRemoveBlankRows(checked);
                        }}
                      />
                    }
                    label={msg('同时移除全空行', 'Remove completely blank rows')}
                  />
                </Stack>
              )}

              {kind === 'dedupe' && (
                <Box>
                  <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 0.5 }}>
                    {msg('根据哪些列判断重复（至少选一列，保留首次出现的行）：', 'Deduplicate by columns (keeps first occurrence):')}
                  </Typography>
                  <Stack direction="row" flexWrap="wrap" gap={1}>
                    {columnOptions.map((col) => (
                      <FormControlLabel
                        key={col.index}
                        control={
                          <Checkbox
                            size="small"
                            checked={dedupeColumns.includes(col.index)}
                            onChange={() => toggleDedupeColumn(col.index)}
                          />
                        }
                        label={col.label}
                      />
                    ))}
                  </Stack>
                </Box>
              )}

              {(kind === 'sum' || kind === 'count') && (
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                  <FormControl size="small" sx={{ minWidth: 180 }}>
                    <InputLabel id="excel-cond-col-label">{msg('条件所在列', 'Condition column')}</InputLabel>
                    <Select
                      labelId="excel-cond-col-label"
                      value={conditionColumn}
                      label={msg('条件所在列', 'Condition column')}
                      onChange={(event) => {
                        invalidateResult();
                        setConditionColumn(Number(event.target.value));
                      }}
                    >
                      {columnOptions.map((col) => (
                        <MenuItem key={col.index} value={col.index}>
                          {col.label}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  <TextField
                    size="small"
                    label={msg('精确匹配的值', 'Exact match value')}
                    value={conditionValue}
                    placeholder={msg('留空则匹配空值', 'Leave blank for empty')}
                    onChange={(event) => {
                      invalidateResult();
                      setConditionValue(event.target.value);
                    }}
                  />
                  {kind === 'sum' && (
                    <FormControl size="small" sx={{ minWidth: 180 }}>
                      <InputLabel id="excel-val-col-label">{msg('求和数值列', 'Value column')}</InputLabel>
                      <Select
                        labelId="excel-val-col-label"
                        value={valueColumn}
                        label={msg('求和数值列', 'Value column')}
                        onChange={(event) => {
                          invalidateResult();
                          setValueColumn(Number(event.target.value));
                        }}
                      >
                        {columnOptions.map((col) => (
                          <MenuItem key={col.index} value={col.index}>
                            {col.label}
                          </MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                  )}
                </Stack>
              )}

              <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap">
                <Button variant="contained" disabled={!canProcess} onClick={processData}>
                  {zh ? OPERATION_TITLES[kind].zh : OPERATION_TITLES[kind].en}
                </Button>
                <Button
                  variant="outlined"
                  disabled={!canDownload}
                  onClick={() => void downloadResult()}
                >
                  {isExporting
                    ? msg('正在生成…', 'Exporting…')
                    : msg('下载新的结果文件 (.xlsx)', 'Download result (.xlsx)')}
                </Button>
              </Stack>
              {downloadMessage && <Alert severity="success">{downloadMessage}</Alert>}
            </Stack>
          </Paper>

          {/* Summary & issues */}
          {result && (
            <Alert severity={result.issues.length ? 'warning' : 'success'}>
              <Typography variant="subtitle2">
                {msg('处理摘要', 'Summary')} ·{' '}
                {msg(
                  `输入 ${result.summary.inputRows} 行 → 输出 ${result.summary.outputRows} 行，改动 ${result.summary.changedCells} 格，删除 ${result.summary.removedRows} 行`,
                  `${result.summary.inputRows} in → ${result.summary.outputRows} out, ${result.summary.changedCells} changed, ${result.summary.removedRows} removed`
                )}
              </Typography>
              {result.aggregate && (
                <Typography variant="body1" fontWeight={700} sx={{ mt: 0.5 }}>
                  {result.kind === 'sum' ? msg('合计', 'Sum') : msg('计数', 'Count')}：
                  {result.aggregate.value}
                  {result.kind === 'count' ? msg(' 行', ' rows') : ''}
                </Typography>
              )}
              {result.issues.length > 0 && (
                <Box component="ul" sx={{ m: 0, pl: 2.5, mt: 0.5 }}>
                  {result.issues.slice(0, 20).map((issue, idx) => (
                    <li key={idx}>
                      {msg(
                        `原表第 ${issue.row} 行、第 ${columnLetter(issue.column - 1)} 列：${issue.message}`,
                        `Row ${issue.row}, Col ${columnLetter(issue.column - 1)}: ${issue.message}`
                      )}
                    </li>
                  ))}
                </Box>
              )}
            </Alert>
          )}

          {/* Side-by-side previews */}
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', lg: 'repeat(2, minmax(0, 1fr))' },
              gap: 2
            }}
          >
            <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 2, minWidth: 0 }}>
              <Typography variant="subtitle2" gutterBottom>
                {msg('原始数据', 'Original')} ({originalTable?.rows.length ?? 0} {msg('行', 'rows')})
              </Typography>
              {originalTable && (
                <TableContainer sx={{ maxHeight: 260 }}>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>#</TableCell>
                        {columnOptions.map((col) => (
                          <TableCell key={col.index} sx={{ whiteSpace: 'nowrap' }}>
                            {col.label}
                          </TableCell>
                        ))}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {originalPreview.map((row, idx) => (
                        <TableRow key={originalTable.rowNumbers[idx]}>
                          <TableCell>{originalTable.rowNumbers[idx]}</TableCell>
                          {columnOptions.map((col) => (
                            <TableCell key={col.index}>{displayCell(row[col.index])}</TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </Paper>

            <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 2, minWidth: 0 }}>
              <Typography variant="subtitle2" gutterBottom>
                {msg('处理结果', 'Result')}{' '}
                {result ? `(${result.rows.length} ${msg('行', 'rows')})` : ''}
              </Typography>
              {result ? (
                <TableContainer sx={{ maxHeight: 260 }}>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>#</TableCell>
                        {columnOptions.map((col) => (
                          <TableCell key={col.index} sx={{ whiteSpace: 'nowrap' }}>
                            {col.label}
                          </TableCell>
                        ))}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {resultPreview.map((row, idx) => (
                        <TableRow key={result.rowNumbers[idx]}>
                          <TableCell>{result.rowNumbers[idx]}</TableCell>
                          {columnOptions.map((col) => (
                            <TableCell key={col.index}>{displayCell(row[col.index])}</TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              ) : (
                <Typography variant="body2" color="text.secondary">
                  {msg('尚未处理。请选择操作并点击处理按钮。', 'Run an operation to preview results.')}
                </Typography>
              )}
            </Paper>
          </Box>
        </>
      )}
    </Stack>
  );
}

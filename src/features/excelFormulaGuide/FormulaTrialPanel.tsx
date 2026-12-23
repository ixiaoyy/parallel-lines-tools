import {
  Alert,
  Box,
  Button,
  Paper,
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
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import expandedPractice from './expandedPractice.json';
import {
  createTrialSheets,
  FormulaTrialError,
  TRIAL_LIMITS,
  type TrialResult,
  type TrialSheet,
  type TrialValue
} from './formulaTrial';
import { createFormulaTrialClient } from './formulaTrialClient';
import { formatTrialValue } from './formulaTrialFormat';
import type { FormulaLesson, PracticeSheet } from './model';

interface FormulaTrialPanelProps {
  lesson: FormulaLesson;
  sourceSheets: PracticeSheet[];
}

function columnName(index: number): string {
  return String.fromCharCode(65 + index);
}

export default function FormulaTrialPanel({
  lesson,
  sourceSheets
}: FormulaTrialPanelProps) {
  const { i18n } = useTranslation('translation');
  const zh = (i18n.resolvedLanguage ?? i18n.language ?? 'zh').startsWith('zh');
  const msg = (cn: string, en: string) => (zh ? cn : en);

  const clientRef = useRef<ReturnType<typeof createFormulaTrialClient> | null>(null);
  if (!clientRef.current) clientRef.current = createFormulaTrialClient();

  const [sheets, setSheets] = useState<TrialSheet[]>(() =>
    createTrialSheets(sourceSheets)
  );
  const [formula, setFormula] = useState(lesson.formula);
  const [sheetName, setSheetName] = useState(lesson.sheetName);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TrialResult | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const generationRef = useRef(0);

  useEffect(() => {
    const client = clientRef.current;
    return () => {
      generationRef.current += 1;
      client?.dispose();
    };
  }, []);

  const activeSheet = useMemo(
    () => sheets.find((sheet) => sheet.name === sheetName) ?? sheets[0],
    [sheetName, sheets]
  );

  const sheetDescription = useMemo(() => {
    if (activeSheet?.name === '练习') {
      return msg(
        '这里只显示当前题目附近的行。B 列可改输入，蓝格可改公式；参考列是原始示例答案。',
        'Showing rows around the current exercise. Edit column B inputs or the highlighted formula cell.'
      );
    }
    if (['筛选练习', '去重练习', '排序练习'].includes(activeSheet?.name ?? '')) {
      return msg(
        '蓝格只输入一次，实际展开结果显示在上方本次计算结果中。C 列是原始示例的固定参考。',
        'Enter the formula once in the highlighted cell; spilled output appears in the result box above.'
      );
    }
    return (
      sourceSheets.find((sheet) => sheet.name === activeSheet?.name)?.description ??
      ''
    );
  }, [activeSheet?.name, msg, sourceSheets]);

  const numberFormat = useMemo(
    () =>
      expandedPractice.exercises.find((exercise) => exercise.id === lesson.id)
        ?.numberFormat,
    [lesson.id]
  );

  const outputText = useMemo(
    () =>
      result?.values
        .map((row) =>
          row.map((value) => formatTrialValue(value, numberFormat)).join(' | ')
        )
        .join('\n') ?? '',
    [numberFormat, result]
  );

  const targetRow = useMemo(
    () => Number(lesson.targetCell.match(/\d+$/)?.[0] ?? 2),
    [lesson.targetCell]
  );

  const rows = useMemo(() => {
    if (!activeSheet) return [];
    const all = activeSheet.rows
      .slice(1)
      .map((cells, index) => ({ cells, row: index + 2 }));
    return activeSheet.name === '练习' && all.length > 10
      ? all.filter(
          (row) =>
            row.row >= Math.max(2, targetRow - 1) && row.row <= targetRow + 1
        )
      : all;
  }, [activeSheet, targetRow]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const target = viewport.querySelector<HTMLElement>('[data-trial-target="true"]');
    viewport.scrollLeft = target
      ? Math.max(
          0,
          viewport.scrollLeft +
            target.getBoundingClientRect().left -
            viewport.getBoundingClientRect().left -
            (viewport.clientWidth - target.offsetWidth) / 2
        )
      : 0;
  }, [sheetName]);

  function isTarget(row: number, column: number): boolean {
    return (
      activeSheet?.name === lesson.sheetName &&
      `${columnName(column)}${row}` === lesson.targetCell
    );
  }

  function editable(row: number, column: number): boolean {
    if (activeSheet?.name !== '练习') {
      return !['筛选练习', '去重练习', '排序练习'].includes(activeSheet?.name ?? '');
    }
    return row === targetRow && column === 1;
  }

  function inputType(row: number, column: number): 'date' | 'number' | 'text' {
    if (activeSheet?.dateColumns.includes(column)) return 'date';
    const initial = sourceSheets.find(
      (sheet) => sheet.name === activeSheet?.name
    )?.rows[row - 2]?.[column];
    return typeof initial === 'number' ? 'number' : 'text';
  }

  function invalidate(showNotice = true) {
    const hadResult = result !== null || busy;
    generationRef.current += 1;
    clientRef.current?.cancel();
    setBusy(false);
    setResult(null);
    setError('');
    setNotice(showNotice && hadResult ? msg('输入已修改，请重新试算。', 'Inputs changed. Recalculate to update.') : '');
  }

  function changeFormula(next: string) {
    invalidate();
    setFormula(next);
  }

  function changeCell(rawValue: string, row: number, column: number) {
    if (!activeSheet) return;
    invalidate();
    const type = inputType(row, column);
    let value: TrialValue = rawValue;
    if (type === 'number') {
      value = rawValue === '' ? null : Number(rawValue);
      if (typeof value === 'number' && !Number.isFinite(value)) {
        setError(msg('请输入有效的数字。', 'Enter a valid number.'));
        return;
      }
    }
    setSheets((prev) =>
      prev.map((sheet) => {
        if (sheet.name !== activeSheet.name) return sheet;
        const nextRows = sheet.rows.map((r, idx) =>
          idx === row - 1 ? r.map((cell, cIdx) => (cIdx === column ? value : cell)) : r
        );
        return { ...sheet, rows: nextRows };
      })
    );
  }

  async function calculate() {
    if (busy || !clientRef.current) return;
    const ownGeneration = ++generationRef.current;
    setBusy(true);
    setError('');
    setNotice('');
    setResult(null);
    try {
      const next = await clientRef.current.calculate({
        formula,
        sheetName: lesson.sheetName,
        targetCell: lesson.targetCell,
        sheets: sheets.map((sheet) => ({
          name: sheet.name,
          dateColumns: [...sheet.dateColumns],
          rows: sheet.rows.map((row) => [...row])
        }))
      });
      if (ownGeneration === generationRef.current) setResult(next);
    } catch (cause) {
      if (ownGeneration === generationRef.current) {
        setError(
          cause instanceof FormulaTrialError
            ? cause.message
            : msg('试算未完成，请重试。', 'Calculation did not complete. Try again.')
        );
      }
    } finally {
      if (ownGeneration === generationRef.current) setBusy(false);
    }
  }

  function cancel() {
    invalidate(false);
    setNotice(msg('已停止本次试算。', 'Calculation stopped.'));
  }

  function reset() {
    invalidate(false);
    setSheets(createTrialSheets(sourceSheets));
    setFormula(lesson.formula);
    setSheetName(lesson.sheetName);
    setNotice(msg('已恢复本题原始示例。', 'Restored original sample data.'));
  }

  return (
    <Paper
      component="section"
      aria-labelledby="formula-trial-title"
      variant="outlined"
      sx={{ p: 2.5, borderRadius: 2 }}
    >
      <Stack spacing={2}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
          <Typography id="formula-trial-title" component="h3" variant="h6">
            {msg('直接在网页输入并试算', 'Try the formula in your browser')}
          </Typography>
          <Button size="small" variant="outlined" onClick={reset}>
            {msg('恢复原始示例', 'Reset sample')}
          </Button>
        </Stack>

        <Typography variant="body2" color="text.secondary">
          {msg(
            '只计算本题示例，不上传。可修改蓝色格公式及输入数据；切换教程或离开后清除改动。',
            'Runs locally on this sample only. Edit the highlighted formula or inputs; changes reset when switching lessons.'
          )}
        </Typography>

        <TextField
          id="trial-formula"
          fullWidth
          multiline
          minRows={2}
          label={msg(
            `本次公式 · ${lesson.sheetName}!${lesson.targetCell}`,
            `Formula · ${lesson.sheetName}!${lesson.targetCell}`
          )}
          value={formula}
          inputProps={{ maxLength: TRIAL_LIMITS.formulaChars, spellCheck: false }}
          onChange={(event) => changeFormula(event.target.value)}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
              event.preventDefault();
              void calculate();
            }
          }}
        />

        <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap">
          <Button variant="contained" disabled={busy} onClick={() => void calculate()}>
            {busy ? msg('正在试算…', 'Calculating…') : msg('试算公式', 'Run formula')}
          </Button>
          {busy && (
            <Button variant="outlined" onClick={cancel}>
              {msg('停止试算', 'Cancel')}
            </Button>
          )}
          <Typography variant="caption" color="text.secondary">
            {msg(
              `${lesson.sheetName}!${lesson.targetCell} · 本次结果不会覆盖参考答案`,
              `${lesson.sheetName}!${lesson.targetCell} · Does not overwrite the reference answer`
            )}
          </Typography>
        </Stack>

        {error && <Alert severity="error">{error}</Alert>}
        {notice && <Alert severity="info">{notice}</Alert>}

        {result && (
          <Alert severity="success" icon={false} sx={{ '& .MuiAlert-message': { width: '100%' } }}>
            <Typography variant="subtitle2" gutterBottom>
              {msg('本次计算结果', 'Calculation result')}
            </Typography>
            <Box
              component="output"
              data-testid="trial-result"
              sx={{
                display: 'block',
                fontFamily: 'monospace',
                fontSize: '1rem',
                fontWeight: 700,
                whiteSpace: 'pre-wrap'
              }}
            >
              {outputText}
            </Box>
            <Typography variant="caption" color="text.secondary">
              {result.values.length} × {result.values[0]?.length ?? 0}
              {numberFormat ? ` · ${msg('显示格式', 'Format')} ${numberFormat}` : ''}
              {numberFormat && result.values.length === 1
                ? ` · ${msg('原始值', 'Raw')} ${String(result.values[0]?.[0] ?? '')}`
                : ''}
            </Typography>
          </Alert>
        )}

        {/* Sheet tabs */}
        <Stack direction="row" spacing={1} flexWrap="wrap" role="group" aria-label={msg('示例工作表', 'Sample sheets')}>
          {sheets.map((sheet) => (
            <Button
              key={sheet.name}
              size="small"
              variant={activeSheet?.name === sheet.name ? 'contained' : 'outlined'}
              aria-pressed={activeSheet?.name === sheet.name}
              onClick={() => setSheetName(sheet.name)}
            >
              {sheet.name}
            </Button>
          ))}
        </Stack>

        {activeSheet && (
          <>
            <Typography variant="caption" color="text.secondary">
              {sheetDescription}
            </Typography>
            <TableContainer
              ref={viewportRef}
              component={Paper}
              variant="outlined"
              tabIndex={0}
              aria-label={msg(`${activeSheet.name}工作表示例，可横向滚动`, `${activeSheet.name} sample sheet`)}
              sx={{ maxHeight: 360 }}
            >
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ width: 44 }} />
                    {(activeSheet.rows[0] ?? []).map((_, index) => (
                      <TableCell key={index} align="center" sx={{ fontWeight: 700 }}>
                        {columnName(index)}
                      </TableCell>
                    ))}
                  </TableRow>
                  <TableRow>
                    <TableCell sx={{ fontWeight: 700 }}>1</TableCell>
                    {(activeSheet.rows[0] ?? []).map((heading, index) => (
                      <TableCell key={index} sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                        {String(heading ?? '')}
                      </TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.row}>
                      <TableCell sx={{ fontWeight: 700 }}>{row.row}</TableCell>
                      {row.cells.map((cell, column) => {
                        const target = isTarget(row.row, column);
                        const canEdit = editable(row.row, column);
                        const type = inputType(row.row, column);
                        return (
                          <TableCell
                            key={column}
                            data-trial-target={target ? 'true' : undefined}
                            sx={{
                              minWidth: target ? 220 : canEdit ? 120 : 88,
                              bgcolor: target ? 'rgba(37, 99, 235, 0.12)' : undefined,
                              p: 0.75
                            }}
                          >
                            {target ? (
                              <input
                                value={formula}
                                aria-label={`${activeSheet.name}!${columnName(column)}${row.row}公式`}
                                type="text"
                                maxLength={TRIAL_LIMITS.formulaChars}
                                placeholder={msg('在此输入公式', 'Enter formula')}
                                spellCheck={false}
                                onChange={(event) => changeFormula(event.target.value)}
                                onKeyDown={(event) => {
                                  if (event.key === 'Enter') {
                                    event.preventDefault();
                                    void calculate();
                                  }
                                }}
                                style={{
                                  width: '100%',
                                  padding: '4px 6px',
                                  fontFamily: 'monospace',
                                  border: '1px solid #2563eb',
                                  borderRadius: 4
                                }}
                              />
                            ) : canEdit ? (
                              <input
                                type={type}
                                value={cell === null ? '' : String(cell)}
                                aria-label={`${activeSheet.name}!${columnName(column)}${row.row}`}
                                maxLength={TRIAL_LIMITS.valueChars}
                                step="any"
                                min={type === 'date' ? '1900-01-01' : undefined}
                                max={type === 'date' ? '9999-12-31' : undefined}
                                onChange={(event) =>
                                  changeCell(event.target.value, row.row, column)
                                }
                                style={{
                                  width: '100%',
                                  padding: '4px 6px',
                                  border: '1px solid rgba(148,163,184,0.6)',
                                  borderRadius: 4
                                }}
                              />
                            ) : (
                              <span>{cell ?? ''}</span>
                            )}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </>
        )}

        <Box component="details" sx={{ fontSize: '0.85rem', color: 'text.secondary' }}>
          <Box component="summary" sx={{ cursor: 'pointer', fontWeight: 600 }}>
            {msg('试算范围与计算引擎', 'Trial limits & calculation engine')}
          </Box>
          <Typography variant="caption" display="block" sx={{ mt: 0.75 }}>
            {msg(
              `支持本页教程的函数及有界单元格范围；不执行宏、JavaScript、网络函数或外链。公式最多 ${TRIAL_LIMITS.formulaChars} 字符、单范围 ${TRIAL_LIMITS.rangeCells} 格、每次 ${TRIAL_LIMITS.timeoutMs / 1000} 秒。`,
              `Supports lesson functions and bounded ranges. Max ${TRIAL_LIMITS.formulaChars} chars, ${TRIAL_LIMITS.rangeCells} cells/range, ${TRIAL_LIMITS.timeoutMs / 1000}s timeout.`
            )}{' '}
            <a
              href="/licenses/excel-formula-engine.txt"
              target="_blank"
              rel="noopener noreferrer"
            >
              {msg('离线计算引擎许可说明', 'Offline engine license')}
            </a>
          </Typography>
        </Box>
      </Stack>
    </Paper>
  );
}

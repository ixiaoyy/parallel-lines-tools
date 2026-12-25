import { lazy, Suspense, useMemo, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, FormControlLabel, Paper, Stack, TextField, Typography
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { alignTables, exportWorkbook, MergeError, type SourceTable } from './service';
import { review, type Policy, type readPreset } from './review';
import Mapping from './Mapping';
import Preview from './Preview';
import { readSheetRecipe, type SheetRecipe } from './workflowRecipe';
import RecipeSave from './RecipeSave';

const AnalysisPanel = lazy(() => import('./analysis/AnalysisPanel'));

interface Props {
  monthly: boolean;
  tables: SourceTable[];
  preset: ReturnType<typeof readPreset>;
  recipe?: SheetRecipe;
  inspectMapping?: boolean;
}

/** 预览和下载使用同一份核对结果，不按预览页截取，也不从浏览器重新读取原文件。 */
export default function ReviewPanel({ tables, preset, monthly, recipe, inspectMapping }: Props) {
  const { t, i18n } = useTranslation();
  const zh = (i18n.resolvedLanguage ?? i18n.language).startsWith('zh');
  const [analyzing, setAnalyzing] = useState(monthly);
  const [mapping, setMapping] = useState(() => recipe ? recipe.slots.map(slot => slot.to) : tables.map(table => table.headers));
  const [key, setKey] = useState(recipe ? recipe.key : preset.key);
  const [trim, setTrim] = useState(recipe ? recipe.trim : preset.trim);
  const [policy, setPolicy] = useState<Policy>('ask');
  const [revision, setRevision] = useState(0);
  const [failed, setFailed] = useState(false);
  const [exportedRevision, setExportedRevision] = useState<number>();
  const source = t('excelMerge.sourceColumn');
  const aligned = useMemo(() => {
    try {
      return alignTables(tables, mapping, source);
    } catch (error) {
      if (error instanceof MergeError && error.issue === 'duplicateHeader') return error;
      throw error;
    }
  }, [tables, mapping, source]);
  const columns = aligned instanceof MergeError ? [] : aligned.headers.slice(0, -1);
  const unknown = key === null || (key !== '' && !columns.includes(key));
  const report = useMemo(() => {
    if (aligned instanceof MergeError || key === null || unknown) return null;
    return review(aligned, key, trim, policy);
  }, [aligned, key, unknown, trim, policy]);

  /** 调整映射、去重列或空格规则都会改变冲突组，必须让用户重新确认保留方式。 */
  function resetDecision() {
    setPolicy('ask');
    setRevision(n => n + 1);
    setFailed(false);
  }

  const audit = report?.notes.length ? {
    name: t('excelMerge.audit'),
    headers: [t('excelMerge.reason'), t('excelMerge.decision'), t('excelMerge.line'), ...report.result.headers],
    rows: report.notes.map(note => [
      { value: t(`excelMerge.${note.reason}` as const) },
      { value: t(note.reason === 'conflict' && report.needsDecision ? 'excelMerge.pending'
        : note.removed ? 'excelMerge.excluded' : 'excelMerge.kept') },
      { value: note.line }, ...note.row
    ])
  } : undefined;

  /** 有未决冲突时没有可下载的候选文件。普通合并仍然只有原来的一张结果表。 */
  function download() {
    if (!report || report.needsDecision) return;
    setFailed(false);
    try {
      const file = exportWorkbook(report.result, t('excelMerge.sheetName'), audit);
      const url = URL.createObjectURL(new Blob([file], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      }));
      const link = document.createElement('a');
      link.href = url;
      link.download = t('excelMerge.filename');
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setExportedRevision(revision);
    } catch {
      setFailed(true);
    }
  }

  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, minWidth: 0 }}>
      <Stack spacing={2}>
        <Mapping tables={tables} mapping={mapping} inspect={inspectMapping}
          onChange={next => { setMapping(next); resetDecision(); }} />
        {aligned instanceof MergeError ? (
          <Alert severity="error">{t('excelMerge.collision', aligned.detail)}</Alert>
        ) : (
          <Stack direction={{ xs: 'column', sm: 'row' }} gap={1.5} alignItems={{ sm: 'center' }}>
            <TextField select size="small" SelectProps={{ native: true }} InputLabelProps={{ shrink: true }}
              sx={{ flex: 1, minWidth: 0 }}
              label={t('excelMerge.field')} value={unknown ? -2 : columns.indexOf(key ?? '')}
              onChange={event => {
                const n = Number(event.target.value);
                setKey(n === -1 ? '' : columns[n]);
                resetDecision();
              }}
              error={unknown}
              helperText={unknown ? key ? t('excelMerge.missingKey', { key }) : t('excelMerge.askKey') : ''}>
              {unknown && <option value={-2} disabled>{t('excelMerge.manual')}</option>}
              <option value={-1}>{t('excelMerge.off')}</option>
              {columns.map((name, i) => <option key={name} value={i}>{name}</option>)}
            </TextField>
            <FormControlLabel label={t('excelMerge.trim')} control={
              <Checkbox checked={trim} onChange={event => { setTrim(event.target.checked); resetDecision(); }} />
            } />
          </Stack>
        )}
        {report && (
          <>
            {key && <Typography variant="body2" color="text.secondary">{t('excelMerge.keyHint')}</Typography>}
            {!!report.conflicts && (
              <>
                <Alert severity="warning">{t('excelMerge.conflicts', { count: report.conflicts })}</Alert>
                {recipe && recipe.conflict !== 'ask' && policy === 'ask' && <Alert severity="info">
                  {zh ? '上次选择：' : 'Previously selected: '}{t(`excelMerge.${recipe.conflict}`)}{zh ? '。新数据的冲突需要重新决定。' : '. Resolve conflicts in the new files before downloading.'}
                </Alert>}
                <TextField select SelectProps={{ native: true }} size="small" label={t('excelMerge.policy')}
                  value={policy} onChange={event => {
                    setPolicy(event.target.value as Policy);
                    setRevision(n => n + 1);
                    setFailed(false);
                  }}>
                  <option value="ask">{t('excelMerge.ask')}</option>
                  <option value="first">{t('excelMerge.first')}</option>
                  <option value="last">{t('excelMerge.last')}</option>
                  <option value="all">{t('excelMerge.all')}</option>
                </TextField>
              </>
            )}
            {!report.needsDecision && (
              <Typography variant="h6" component="h2" role="status">
                {t('excelMerge.done', { count: report.result.rows.length })}
              </Typography>
            )}
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(3, 1fr)', sm: 'repeat(5, 1fr)' }, gap: 1 }}>
              {(['input', 'output', 'duplicates', 'removed', 'anomalies'] as const).map(metric => (
                <Box key={metric}>
                  <Typography variant="body2" color="text.secondary">{t(`excelMerge.${metric}` as const)}</Typography>
                  <Typography fontWeight={600} variant="h6" component="p">
                    {metric === 'output' ? report.result.rows.length : report[metric]}
                  </Typography>
                </Box>
              ))}
            </Box>
            <Typography variant="body2" color="text.secondary">
              {t('excelMerge.totals')} {trim && t('excelMerge.trimmed', { count: report.trimmed })}
            </Typography>
            {report.result.formulasWithoutValue > 0 && (
              <Alert severity="warning">
                {t('excelMerge.missingFormulaResults', { count: report.result.formulasWithoutValue })}
              </Alert>
            )}
            {audit && (
              <>
                <Preview key={'audit' + revision} sheet={audit} title={audit.name} notes={report.notes} />
                <Typography variant="body2" color="text.secondary">{t('excelMerge.auditNote')}</Typography>
              </>
            )}
            {!report.needsDecision && (
              analyzing ? (
                <Suspense fallback={<Typography>{zh ? '正在打开分析面板…' : 'Opening analysis…'}</Typography>}>
                  {/* 规则或保留方式变化时销毁旧计算、文件和解读会话。 */}
                  <AnalysisPanel key={revision} data={report} zh={zh} />
                </Suspense>
              ) : (
                <Button variant="outlined" onClick={() => setAnalyzing(true)}>
                  {zh ? '分析月度趋势并生成图表报告' : 'Analyze monthly trends and create a report'}
                </Button>
              )
            )}
            <Preview key={'rows' + revision} sheet={report.result} title={t('excelMerge.preview')} />
            <Button sx={{ alignSelf: 'flex-start' }} variant="contained" disabled={report.needsDecision} onClick={download}>
              {t('excelMerge.download')}
            </Button>
            {!failed && exportedRevision === revision && (
              <RecipeSave key={revision} zh={zh} recipe={readSheetRecipe({
                type: 'pingx-excel-merge-v1',
                slots: tables.map((table, i) => ({ from: table.headers, to: mapping[i] })),
                key, trim, conflict: policy
              })} />
            )}
            {failed && <Alert severity="error">{t('excelMerge.errors.export')}</Alert>}
          </>
        )}
      </Stack>
    </Paper>
  );
}

import { Alert, Box, Button, LinearProgress, Paper, Stack, Typography } from '@mui/material';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { initialRules, Mapping } from './Mapping';
import { Preview } from './Preview';
import { validRules } from './reconcile';
import { useSheetReconcile } from './useSheetReconcile';
import { issueLabel } from './wording';

export default function SheetReconcile() {
  const { t, i18n } = useTranslation();
  const zh = (i18n.resolvedLanguage ?? i18n.language).startsWith('zh');
  const language = zh ? 0 : 1;
  const msg = (cn: string, en: string) => zh ? cn : en;
  const [files, setFiles] = useState<[File | null, File | null]>([null, null]);
  const fileInputs = useRef<(HTMLInputElement | null)[]>([]);
  const [rules, setRules] = useState(initialRules);
  const state = useSheetReconcile(zh);
  const { busy, tables, failure, result } = state;
  const mappingOK = tables && validRules(rules, [tables[0].headers.length, tables[1].headers.length]);
  const error = !failure ? null : failure.kind === 'invalidFile'
    ? `${failure.side} · ` + t(`excelMerge.errors.${failure.issue}`, failure.detail)
    : issueLabel[failure.issue][language];

  return (
    <Stack spacing={2.5} sx={{ maxWidth: 1040, mx: 'auto', px: { xs: 2, sm: 3 }, py: 3 }}>
      <Paper variant="outlined" id="sheet-reconcile-input" sx={{ p: { xs: 2, sm: 3 }, scrollMarginTop: 96 }}>
        <Stack spacing={2}>
          <Typography component="h2" variant="h6">{msg('1. 选择两份表格', '1. Select two tables')}</Typography>
          <Typography variant="body2" color="text.secondary">
            {msg('文件不上传，也不调用模型。支持 XLSX 首张工作表和 UTF-8 逗号分隔 CSV；两表合计最多 20 MiB、25,000 条数据行和 500,000 个单元格，每表最多 100 列。',
              'Files stay in your browser, with no model calls. Use the first sheet of an XLSX or a comma-delimited UTF-8 CSV. Combined limit: 20 MiB, 25,000 data rows and 500,000 cells, up to 100 columns per table.')}
          </Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5 }}>
            {(['A', 'B'] as const).map((side, place) => (
              <Stack key={side} spacing={1} sx={{ p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1, minWidth: 0 }}>
                <Typography variant="subtitle2">{msg(`表 ${side}`, `Table ${side}`)}</Typography>
                <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{files[place]?.name ?? msg('尚未选择文件', 'No file selected')}</Typography>
                {tables && <Typography variant="caption" color="text.secondary">
                  {msg(`${tables[place].rows} 条数据 · ${tables[place].headers.length} 列`, `${tables[place].rows} rows · ${tables[place].headers.length} columns`)}
                </Typography>}
                <Button variant="outlined" size="small" sx={{ alignSelf: 'start' }} onClick={() => fileInputs.current[place]?.click()}>
                  {files[place] ? msg(`更换表 ${side}`, `Replace table ${side}`) : msg(`选择表 ${side}`, `Choose table ${side}`)}
                </Button>
                <input
                  type="file" hidden accept=".xlsx,.csv" data-testid={`file-${side}`}
                  ref={element => { fileInputs.current[place] = element; }}
                  onChange={event => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    const next: typeof files = [...files];
                    next[place] = file;
                    state.reset();
                    setFiles(next);
                    setRules(initialRules());
                    event.target.value = '';
                  }}
                />
              </Stack>
            ))}
          </Box>
          {!tables && <Stack direction="row" gap={1} useFlexGap flexWrap="wrap">
            <Button variant="contained" disabled={!files[0] || !files[1] || !!busy}
              onClick={() => files[0] && files[1] && state.request({ kind: 'read', files: [files[0], files[1]] })}>
              {msg('读取列名', 'Read columns')}
            </Button>
          </Stack>}
        </Stack>
      </Paper>
      {busy && <Stack spacing={1}>
        <LinearProgress aria-label={msg('本地处理中', 'Processing locally')} />
        <Button size="small" onClick={() => { state.reset(); setRules(initialRules()); }} sx={{ alignSelf: 'start' }}>{msg('取消处理并清除核对状态', 'Cancel and clear the review')}</Button>
      </Stack>}
      {error && <Alert severity="error">{error}</Alert>}
      {tables && (
        <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
          <Stack spacing={2}>
            <Typography component="h2" variant="h6">{msg('2. 对应两表字段', '2. Map columns')}</Typography>
            {tables.some(table => table.headers.length < 2) && <Alert severity="info">
              {msg('每表至少需要一列关联键和一列核对字段。只有一列时，可用工具箱的两列名单核对。',
                'Each table needs at least one key and one comparison column. For a single column per table, use the list comparison tool.')}
            </Alert>}
            <Box component="fieldset" disabled={!!busy} sx={{ p: 0, m: 0, border: 0, minWidth: 0 }}>
              <Mapping tables={tables} rules={rules} msg={msg} change={next => { state.clearResult(); setRules(next); }} />
            </Box>
            <Button variant="contained" disabled={!mappingOK || !!busy} sx={{ alignSelf: 'start' }}
              onClick={() => { state.clearResult(); state.request({ kind: 'compare', rules }); }}>
              {msg('开始核对', 'Compare tables')}
            </Button>
          </Stack>
        </Paper>
      )}
      {result && (
        <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
          <Stack spacing={2}>
            <Typography component="h2" variant="h6">{msg('3. 检查并导出明细', '3. Review and export')}</Typography>
            <Preview result={result} page={state.page} filter={state.filter} index={state.index}
              busy={!!busy} downloaded={state.downloaded} msg={msg} language={language}
              request={(filter, index) => state.request({ kind: 'page', filter, index })}
              save={() => state.request({ kind: 'export', zh })} />
          </Stack>
        </Paper>
      )}
    </Stack>
  );
}

import { useState } from 'react';
import { Alert, Button, Grid, Paper, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { ToolComponentProps } from '@tools/defineTool';
import BaseFileInput from '@components/input/BaseFileInput';
import PictureAsPdfOutlinedIcon from '@mui/icons-material/PictureAsPdfOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import PdfExport from '../PdfExport';
import { usePdfTask } from '../usePdfTask';
import { deskPages, selection } from './selection';

const examples = ['1,5-8', '1,10', '3-7'];

/** 先核对页数和范围再导出。示例和工作台预填只改页码，不能替换已选文件。 */
export default function SplitPdf({ title }: ToolComponentProps) {
  const { t } = useTranslation('pdf');
  const task = usePdfTask();
  const [preset] = useState(() => deskPages(window.location.hash));
  const [range, setRange] = useState(preset);
  const source = task.sources[0];
  const info = source && task.byId.get(source.id);
  const chosen = range === null ? 'invalidPreset' : selection(range, task.ready ? task.total : undefined);
  const valid = typeof chosen !== 'string';

  /** 同步作废旧下载；仅更改文字时不重新读取 PDF。 */
  function updateRange(value: string) {
    task.invalidate();
    setRange(value);
  }

  return (
    <Stack id="tool" aria-label={title} spacing={2}>
      <Typography color="text.secondary">{t('pdfTask.local')}</Typography>
      <Grid container rowSpacing={2}>
        <Grid item xs={12} md={6} sx={{ pr: { md: 3 }, minWidth: 0 }}>
          <BaseFileInput
            type="pdf"
            key={source?.id ?? 'empty'}
            title={t('pdfTask.source')}
            value={task.ready ? source.file : null}
            onChange={file => {
              // 文件选择器也可能返回空或错误的 MIME；本机预览只按 PDF 打开。
              if (!file) return task.change([]);
              const pdf = file.type === 'application/pdf' ? file :
                new File([file], file.name, { type: 'application/pdf', lastModified: file.lastModified });
              task.select([pdf]);
            }}
            accept={['application/pdf']}
          >
            {({ preview }) => (
              <Stack alignItems="center" justifyContent="center" spacing={1.5}
                sx={{ bgcolor: 'background.paper', width: '100%', height: '100%', px: 2 }}>
                <PictureAsPdfOutlinedIcon color="primary" sx={{ fontSize: 44 }} />
                <Typography fontWeight={600} textAlign="center" sx={{ overflowWrap: 'anywhere', maxWidth: '100%' }}>
                  {source.file.name} · {t('pdfTask.pages', { count: task.total })}
                </Typography>
                <Button component="a" href={preview} target="_blank" rel="noopener noreferrer"
                  endIcon={<OpenInNewIcon />} variant="outlined">
                  {t('pdfTask.previewSource')}
                </Button>
              </Stack>
            )}
          </BaseFileInput>
          {source && !task.ready && (
            <Typography sx={{ overflowWrap: 'anywhere' }}>
              {source.file.name}
            </Typography>
          )}
          {source && !task.ready && !task.stage && (
            <Button onClick={() => task.change([])}>{t('pdfTask.clear')}</Button>
          )}
          {info && 'issue' in info && (
            <Alert severity="error" sx={{ mt: 1 }}>{t(`pdfTask.${info.issue}` as const)}</Alert>
          )}
        </Grid>
        <Grid item xs={12} md={6} sx={{ minWidth: 0 }}>
          <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
            <Stack spacing={2}>
              {preset && range === preset && <Alert severity="info">{t('pdfTask.preset')}</Alert>}
              <TextField
                fullWidth
                label={t('pdfTask.range')}
                value={range ?? ''}
                onChange={event => updateRange(event.target.value)}
                placeholder={t('splitPdf.pageRangesPlaceholder')}
                error={!valid}
                helperText={valid ? t('pdfTask.hint') : t(`pdfTask.${chosen}` as const)}
              />
              <Stack id="examples" direction="row" alignItems="center" gap={0.75} flexWrap="wrap">
                <Typography variant="body2" color="text.secondary">{t('pdfTask.examples')}</Typography>
                {examples.map(example => (
                  <Button key={example} variant="outlined" size="small" onClick={() => updateRange(example)}>
                    {example}
                  </Button>
                ))}
                <Button size="small" onClick={() => updateRange('')}>{t('pdfTask.all')}</Button>
              </Stack>
              {valid && task.ready && (
                <Typography role="status" fontWeight={600} sx={{ overflowWrap: 'anywhere' }}>
                  {range?.trim()
                    ? t('pdfTask.rangeSummary', { range: chosen.summary, count: chosen.count })
                    : t('pdfTask.fullSummary', { count: task.total })}
                </Typography>
              )}
              <PdfExport
                task={task}
                action="extract"
                count={valid ? chosen.count : 0}
                onExport={() => { if (range !== null && valid) task.extract(range); }}
              />
            </Stack>
          </Paper>
        </Grid>
      </Grid>
    </Stack>
  );
}

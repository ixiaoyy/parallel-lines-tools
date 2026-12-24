import { Grid, Paper, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import ToolMultiplePdfInput from '@components/input/ToolMultiplePdfInput';
import { ToolComponentProps } from '@tools/defineTool';
import PdfExport from '../PdfExport';
import { usePdfTask } from '../usePdfTask';

/** 合并清单是唯一的导出顺序，文件名相同也不自动合并或去重。 */
export default function MergePdf({ title }: ToolComponentProps) {
  const { t } = useTranslation('pdf');
  const task = usePdfTask();
  const { sources, byId } = task;
  const rows = sources.map(({ file, id }) => {
    const info = byId.get(id);
    const status = !info ? '' : 'issue' in info
      ? t(`pdfTask.${info.issue}` as const) : t('pdfTask.pages', { count: info.pages });
    return {
      id, name: file.name, invalid: !!info && 'issue' in info,
      detail: [(file.size / 1024).toFixed(1) + ' KiB', status].filter(Boolean).join(' · ')
    };
  });

  /** 上下移动只重排引用，保留原件和已读取的文件信息。 */
  function move(from: number, to: number) {
    const next = [...sources];
    next.splice(to, 0, ...next.splice(from, 1));
    task.change(next);
  }

  return (
    <Stack id="tool" aria-label={title} spacing={2}>
      <Typography color="text.secondary">{t('pdfTask.local')}</Typography>
      <Grid container rowSpacing={2}>
        <Grid item xs={12} md={7} sx={{ pr: { md: 3 }, minWidth: 0 }}>
          <ToolMultiplePdfInput
            rows={rows}
            onAdd={files => task.select(files, true)}
            onMove={move}
            onRemove={index => task.change(sources.filter((_, i) => i !== index))}
            onClear={() => task.change([])}
          />
        </Grid>
        <Grid item xs={12} md={5} sx={{ minWidth: 0 }}>
          <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
            <Stack spacing={2}>
              <Typography variant="h6" component="h2">{t('pdfTask.order')}</Typography>
              <Typography>{t('pdfTask.mergeHint')}</Typography>
              {task.ready && (
                <Typography role="status" fontWeight={600}>
                  {t('pdfTask.mergeSummary', { files: sources.length, count: task.total })}
                </Typography>
              )}
              <PdfExport task={task} action="merge" count={task.total} onExport={task.merge} />
            </Stack>
          </Paper>
        </Grid>
      </Grid>
    </Stack>
  );
}

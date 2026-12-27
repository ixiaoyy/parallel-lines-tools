import { type ReactNode } from 'react';
import { Box, Paper, Stack, Typography } from '@mui/material';
import LockOutlined from '@mui/icons-material/LockOutlined';
import { useTranslation } from 'react-i18next';
import ToolMultiplePdfInput from '@components/input/ToolMultiplePdfInput';
import type { usePdfTask } from './usePdfTask';

type Props = {
  title: string;
  task: ReturnType<typeof usePdfTask>;
  mode: 'merge' | 'extract';
  pages?: ReactNode;
  children: ReactNode;
};

/** 两种任务共用原件区和导出区。合并页码按当前顺序累加，全部核对前不猜测页段。 */
export default function PdfWorkspace({ title, task, mode, pages, children }: Props) {
  const { t } = useTranslation('pdf');
  const multiple = mode === 'merge';
  let offset = 0;
  const rows = task.sources.map(({ id, file }) => {
    const info = task.byId.get(id);
    const detail = [(file.size / 1024).toFixed(1) + ' KiB'];
    if (info && 'issue' in info) detail.push(t(`pdfTask.${info.issue}` as const));
    if (info && 'pages' in info) {
      detail.push(t('pdfTask.pages', { count: info.pages }));
      if (multiple && task.ready) {
        const start = offset + 1;
        offset += info.pages;
        detail.push(t('pdfTask.outputPages', { range: start === offset ? String(start) : start + '–' + offset }));
      }
    }
    return {
      id, file, detail: detail.join(' · '),
      invalid: !!info && 'issue' in info, previewable: !!info && 'pages' in info
    };
  });

  /** 移动使用选择时的编号，文件重名或同一原件重复加入也保持独立。 */
  function move(from: number, to: number) {
    const next = [...task.sources];
    next.splice(to, 0, ...next.splice(from, 1));
    task.change(next);
  }

  return (
    <Stack id="tool" aria-label={title} spacing={1.75} sx={{ scrollMarginBottom: 76 }}>
      <Stack direction="row" alignItems="center" gap={0.75} color="text.secondary">
        <LockOutlined sx={{ fontSize: 16 }} />
        <Typography variant="body2">{t('pdfTask.local')}</Typography>
      </Stack>
      <Box sx={{ display: 'grid', alignItems: 'start', gap: 2,
        gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1.25fr) minmax(0, 1fr)' } }}>
        <ToolMultiplePdfInput
          multiple={multiple} rows={rows} onAdd={files => task.select(files, multiple)}
          onMove={move} onRemove={index => task.change(task.sources.filter((_, i) => i !== index))}
          onClear={() => task.change([])}
        >{pages}</ToolMultiplePdfInput>
        <Paper variant="outlined" sx={{ minWidth: 0, p: { xs: 2, sm: 2.5 }, borderRadius: 3 }}>
          <Stack spacing={1.75}>
            {children}
          </Stack>
        </Paper>
      </Box>
    </Stack>
  );
}

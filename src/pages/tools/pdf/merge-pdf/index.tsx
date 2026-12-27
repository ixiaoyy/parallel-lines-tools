import { Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { ToolComponentProps } from '@tools/defineTool';
import PdfExport from '../PdfExport';
import PdfWorkspace from '../PdfWorkspace';
import { usePdfTask } from '../usePdfTask';

/** 按清单顺序导出完整副本；受限文件仍须先移除或更换。 */
export default function MergePdf({ title }: ToolComponentProps) {
  const { t } = useTranslation('pdf');
  const task = usePdfTask();
  return (
    <PdfWorkspace title={title} task={task} mode="merge">
      <Typography component="h2" fontSize={17} fontWeight={600}>{t('pdfTask.output')}</Typography>
      <Typography variant="body2" color="text.secondary">{t('pdfTask.mergeHint')}</Typography>
      {task.ready && (
        <Typography role="status" fontWeight={600}>
          {t('pdfTask.mergeSummary', { files: task.sources.length, count: task.total })}
        </Typography>
      )}
      <PdfExport task={task} action="merge" count={task.total} onExport={task.merge} />
    </PdfWorkspace>
  );
}

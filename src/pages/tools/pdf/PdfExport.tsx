import { Alert, Box, Button, CircularProgress, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import DownloadIcon from '@mui/icons-material/Download';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import type { usePdfTask } from './usePdfTask';

interface ExportProps {
  task: ReturnType<typeof usePdfTask>;
  action: 'extract' | 'merge';
  count: number;
  onExport: () => void;
}

/** 仅在用户选择预览时打开浏览器阅读器，避免源文件和结果各自自动加载一次。 */
function SavedPdf({ file }: { file: File }) {
  const { t } = useTranslation();
  const [url, setUrl] = useState('');
  useEffect(() => {
    const local = URL.createObjectURL(file);
    setUrl(local);
    return () => URL.revokeObjectURL(local);
  }, [file]);

  return (
    <Stack direction="row" gap={1} flexWrap="wrap" mt={1}>
      <Button component="a" href={url} variant="contained" download={file.name}
        data-traffic-action="tool_download" disabled={!url} startIcon={<DownloadIcon />}>
        {t('resultFooter.download')}
      </Button>
      <Button component="a" href={url} target="_blank" rel="noopener noreferrer"
        disabled={!url} endIcon={<OpenInNewIcon />}>
        {t('toolFileResult.preview')}
      </Button>
    </Stack>
  );
}

/** 只展示本次输入的完整成品。生成前可核对，取消或失败后保留可编辑清单。 */
export default function PdfExport({ task, action, count, onExport }: ExportProps) {
  const { t } = useTranslation('pdf');
  const { stage, result, notice, ready } = task;
  return (
    <Stack spacing={1.5}>
      {notice && (
        <Alert severity={notice === 'cancelled' ? 'info' : 'warning'}>
          {t(`pdfTask.${notice}` as const)}
        </Alert>
      )}
      {stage ? (
        <Stack direction="row" alignItems="center" spacing={1.5}>
          <CircularProgress size={18} />
          <Typography role="status">{t(`pdfTask.${stage}` as const)}</Typography>
          <Button onClick={task.cancel}>{t('pdfTask.cancel')}</Button>
        </Stack>
      ) : result ? (
        <Box>
          <Typography role="status" color="success.main" sx={{ overflowWrap: 'anywhere', mb: 1 }}>
            {t('pdfTask.complete', { file: result.name, count })}
          </Typography>
          <SavedPdf file={result} />
        </Box>
      ) : notice && !ready ? (
        <Button variant="outlined" onClick={task.retry}>{t('pdfTask.retry')}</Button>
      ) : (
        <Button variant="contained" size="large" disabled={!ready || !count} onClick={onExport}>
          {t(action === 'merge' ? 'pdfTask.merge' : 'pdfTask.extract')}
        </Button>
      )}
      <Typography variant="body2" color="text.secondary">{t('pdfTask.preserve')}</Typography>
    </Stack>
  );
}

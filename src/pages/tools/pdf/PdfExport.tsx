import { Alert, Box, Button, LinearProgress, Stack, Typography } from '@mui/material';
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
      <Button component="a" href={url} variant="contained" download={file.name} size="large" disableElevation
        sx={{ flex: '1 1 120px', borderRadius: 2 }}
        data-traffic-action="tool_download" disabled={!url} startIcon={<DownloadIcon />}>
        {t('resultFooter.download')}
      </Button>
      <Button component="a" href={url} target="_blank" rel="noopener noreferrer" variant="outlined" sx={{ borderRadius: 2 }}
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
  const progress = stage === 'reading' && task.sources.length > 1;
  return (
    <Stack spacing={1.5}>
      {notice && (
        <Alert severity={notice === 'cancelled' ? 'info' : 'warning'}>
          {t(`pdfTask.${notice}` as const)}
        </Alert>
      )}
      {stage ? (
        <Stack spacing={0.5}>
          <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
            <Typography role="status" variant="body2">{t(`pdfTask.${stage}` as const)}
              {progress && ` ${task.byId.size} / ${task.sources.length}`}
            </Typography>
            <Button onClick={task.cancel}>{t('pdfTask.cancel')}</Button>
          </Stack>
          <LinearProgress variant={progress ? 'determinate' : 'indeterminate'}
            value={progress ? task.byId.size / task.sources.length * 100 : undefined} />
        </Stack>
      ) : result ? (
        <Box>
          <Typography role="status" variant="body2" color="success.main" sx={{ overflowWrap: 'anywhere', mb: 1 }}>
            {t('pdfTask.complete', { file: result.name, count })} ·{' '}
            <Box component="span" sx={{ whiteSpace: 'nowrap' }}>{(result.size / 1024).toFixed(1)} KiB</Box>
          </Typography>
          <SavedPdf file={result} />
        </Box>
      ) : notice && !ready ? (
        <Button variant="outlined" onClick={task.retry}>{t('pdfTask.retry')}</Button>
      ) : (
        <Button variant="contained" size="large" disableElevation sx={{ borderRadius: 2, minHeight: 44 }}
          disabled={!ready || !count} onClick={onExport}>
          {t(action === 'merge' ? 'pdfTask.merge' : 'pdfTask.extract')}
        </Button>
      )}
      <Typography variant="body2" color="text.secondary" sx={{ pr: { xs: 4, sm: 0 } }}>
        {t('pdfTask.preserve')}
      </Typography>
    </Stack>
  );
}

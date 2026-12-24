import {
  Alert,
  Box,
  Button,
  Paper,
  Stack,
  Typography
} from '@mui/material';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { readBatch, limits, MergeError, type SourceTable } from './service';
import { readPreset } from './review';
import ReviewPanel from './ReviewPanel';

export default function ExcelMerge() {
  const { t } = useTranslation();
  const [files, setFiles] = useState<File[]>([]);
  const [result, setResult] = useState<SourceTable[] | null>(null);
  const [preset] = useState(() => readPreset(window.location.hash));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  /** 文件改变即丢弃已确认的映射和去重选择，不能下载前一批结果。 */
  function changeFiles(next: File[]) {
    setFiles(next);
    setResult(null);
    setError('');
  }

  /** 只在用户确认读取后解析，不自动丢弃不支持的文件。 */
  async function merge() {
    setBusy(true);
    setResult(null);
    setError('');
    try {
      setResult(await readBatch(files));
    } catch (cause) {
      setError(
        cause instanceof MergeError
          ? t(`excelMerge.errors.${cause.issue}`, cause.detail)
          : t('excelMerge.errors.unexpected')
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack
      spacing={3}
      sx={{ maxWidth: 980, mx: 'auto', px: { xs: 2, sm: 3 }, py: 3 }}
    >
      <Paper
        id="excel-merge-upload"
        tabIndex={-1}
        role="region"
        aria-labelledby="excel-merge-upload-title"
        variant="outlined"
        sx={{ p: { xs: 2, sm: 3 }, scrollMarginTop: 96 }}
      >
        <Stack spacing={2} alignItems="flex-start">
          <Typography id="excel-merge-upload-title" variant="h6" component="h2">
            {t('excelMerge.addTitle')}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {t('excelMerge.fileRules')}
          </Typography>
          {preset.desk && (
            <Alert severity={preset.invalid ? 'warning' : 'info'}>
              {t(preset.invalid ? 'excelMerge.invalidPreset' : 'excelMerge.desk')}
            </Alert>
          )}
          <input
            hidden
            ref={fileInput}
            data-testid="excel-merge-files"
            type="file"
            accept=".xlsx,.csv"
            multiple
            disabled={busy}
            onChange={(event) => {
              changeFiles([...files, ...Array.from(event.target.files ?? [])]);
              event.target.value = '';
            }}
          />
          <Button
            variant="outlined"
            onClick={() => fileInput.current?.click()}
            disabled={busy || files.length >= limits.files}
          >
            {t(files.length ? 'excelMerge.addMore' : 'excelMerge.choose')}
          </Button>
          {files.length > 0 && (
            <Stack
              component="ul"
              spacing={0.5}
              sx={{ width: '100%', p: 0, m: 0, listStyle: 'none' }}
            >
              {files.map((file, i) => (
                <Stack
                  key={i}
                  component="li"
                  direction="row"
                  justifyContent="space-between"
                  alignItems="center"
                  spacing={1}
                >
                  <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                    {file.name}
                  </Typography>
                  <Button
                    size="small"
                    disabled={busy}
                    aria-label={t('excelMerge.removeLabel', {
                      file: file.name
                    })}
                    onClick={() => changeFiles(files.filter((_, j) => j !== i))}
                  >
                    {t('excelMerge.remove')}
                  </Button>
                </Stack>
              ))}
            </Stack>
          )}
          <Button
            variant="contained"
            disabled={!files.length || busy || !!result}
            onClick={() => void merge()}
          >
            {t(busy ? 'excelMerge.working' : files.length === 1 ? 'excelMerge.clean' : 'excelMerge.merge')}
          </Button>
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </Paper>
      {result && <ReviewPanel tables={result} preset={preset} />}
      <Box>
        <Typography variant="h6" component="h2">
          {t('excelMerge.rulesTitle')}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {t('excelMerge.rules')}
        </Typography>
      </Box>
    </Stack>
  );
}

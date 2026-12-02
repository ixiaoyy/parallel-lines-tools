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
  Typography
} from '@mui/material';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  exportWorkbook,
  limits,
  MergeError,
  mergeWorkbooks,
  previewValue,
  type MergedWorkbook
} from './service';

const PREVIEW_ROWS = 10;

export default function ExcelMerge() {
  const { t } = useTranslation();
  const [files, setFiles] = useState<File[]>([]);
  const [result, setResult] = useState<MergedWorkbook | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  function changeFiles(next: File[]) {
    setFiles(next);
    setResult(null);
    setError('');
  }

  async function merge() {
    setBusy(true);
    setResult(null);
    setError('');
    try {
      setResult(await mergeWorkbooks(files, t('excelMerge.sourceColumn')));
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

  function download() {
    if (!result) return;
    try {
      const file = exportWorkbook(result, t('excelMerge.sheetName'));
      const url = URL.createObjectURL(
        new Blob([file], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        })
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = t('excelMerge.filename');
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch {
      setError(t('excelMerge.errors.export'));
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
          <input
            hidden
            ref={fileInput}
            data-testid="excel-merge-files"
            type="file"
            accept=".xlsx"
            multiple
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
            disabled={files.length < 2 || busy}
            onClick={() => void merge()}
          >
            {t(busy ? 'excelMerge.working' : 'excelMerge.merge')}
          </Button>
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </Paper>
      {result && (
        <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, minWidth: 0 }}>
          <Stack spacing={2} alignItems="flex-start">
            <Typography variant="h6" component="h2" role="status">
              {t('excelMerge.done', { count: result.rows.length })}
            </Typography>
            {result.formulasWithoutValue > 0 && (
              <Alert severity="warning">
                {t('excelMerge.missingFormulaResults', {
                  count: result.formulasWithoutValue
                })}
              </Alert>
            )}
            <Button variant="contained" onClick={download}>
              {t('excelMerge.download')}
            </Button>
            <Typography variant="body2" color="text.secondary">
              {t('excelMerge.preview')}
            </Typography>
            <TableContainer
              tabIndex={0}
              role="region"
              aria-label={t('excelMerge.preview')}
              sx={{ overflowX: 'auto', maxWidth: '100%' }}
            >
              <Table
                size="small"
                sx={{
                  '& td, & th': {
                    minWidth: 96,
                    maxWidth: 300,
                    overflowWrap: 'anywhere'
                  }
                }}
              >
                <TableHead>
                  <TableRow>
                    {result.headers.map((header) => (
                      <TableCell key={header} scope="col">
                        {header}
                      </TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {result.rows.slice(0, PREVIEW_ROWS).map((row, r) => (
                    <TableRow key={r}>
                      {row.map((cell, c) => (
                        <TableCell key={c}>{previewValue(cell)}</TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Stack>
        </Paper>
      )}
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

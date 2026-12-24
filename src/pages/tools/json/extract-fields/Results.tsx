import { useState } from 'react';
import { Alert, Box, Button, Stack, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { serialize, type ExtractionRow } from './service';
import type { Mode } from './rules';

const filters = ['all', 'matched', 'missing', 'invalid'] as const;
const pageSize = 20;

/** 分页、筛选仅用于检查；导出固定使用本次提取的全部明细。 */
export default function Results({ rows, mode }: { rows: ExtractionRow[]; mode: Mode }) {
  const { t } = useTranslation('json', { keyPrefix: 'extractFields' });
  const [filter, setFilter] = useState<typeof filters[number]>('all');
  const [offset, setOffset] = useState(0);
  const [manual, setManual] = useState('');
  const [notice, setNotice] = useState('');
  const shown = filter === 'all' ? rows : rows.filter(row => row.status === filter);
  const end = Math.min(shown.length, offset + pageSize);
  const counts = { all: rows.length, matched: 0, missing: 0, invalid: 0 };
  rows.forEach(row => counts[row.status]++);

  /** 复制 JSON 数组保留值类型；剪贴板权限不足时提供同一份文本。 */
  async function copy() {
    const data = serialize(rows, false);
    setNotice('');
    try {
      await navigator.clipboard.writeText(data);
      setManual('');
      setNotice(t('copied'));
    } catch {
      setManual(data);
    }
  }

  /** 导出所有记录，不把缺失字段写成 null，也不附上解析失败的原始行。 */
  function download() {
    setNotice('');
    try {
      const file = new Blob([serialize(rows, true)], { type: 'application/json' });
      const url = URL.createObjectURL(file);
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'extracted-fields.json';
      link.click();
    } catch {
      setNotice(t('downloadError'));
    }
  }

  return (
    <Stack spacing={1.5} component="section" aria-label={t('detail')} sx={{ minWidth: 0 }}>
      <Typography variant="h6" component="h2">{t('detail')}</Typography>
      <Stack direction="row" flexWrap="wrap" gap={1}>
        {filters.map(item => (
          <Button key={item} size="small" disabled={!counts[item]} aria-pressed={filter === item}
            variant={filter === item ? 'contained' : 'outlined'}
            onClick={() => { setFilter(item); setOffset(0); }}>
            {t(item)} · {counts[item]}
          </Button>
        ))}
      </Stack>
      {!!counts.invalid && <Alert severity="warning">{t(mode === 'text' ? 'invalidText' : 'invalidJson')}</Alert>}
      <TableContainer tabIndex={0} role="region" aria-label={t('detail')} sx={{ maxHeight: 440 }} key={filter + offset}>
        <Table stickyHeader size="small"
          sx={{
            tableLayout: { xs: 'fixed', sm: 'auto' },
            '& td, & th': { minWidth: { sm: 96 }, maxWidth: 340, px: { xs: 0.75, sm: 2 }, overflowWrap: 'anywhere' },
            '& th:nth-of-type(1)': { width: { xs: '24%', sm: 'auto' } },
            '& th:nth-of-type(2)': { width: { xs: '18%', sm: 'auto' } },
            '& th:nth-of-type(3)': { width: { xs: '22%', sm: 'auto' } }
          }}>
          <TableHead>
            <TableRow>
              <TableCell>{t('position')}</TableCell>
              <TableCell>{t('key')}</TableCell>
              <TableCell>{t('status')}</TableCell>
              <TableCell>{t('value')}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {shown.slice(offset, end).map((row, i) => (
              <TableRow key={i}>
                <TableCell>
                  {row.line && t('line', { n: row.line })} {row.path && <code>{row.path}</code>}
                  {!row.line && !row.path && t('document')}
                </TableCell>
                <TableCell translate="no">{row.field ?? '—'}</TableCell>
                <TableCell sx={{ color: row.status === 'invalid' ? 'error.main' :
                  row.status === 'missing' ? 'warning.main' : 'text.primary' }}>
                  {t(row.status)}
                </TableCell>
                <TableCell translate="no">
                  {row.status === 'matched' ? (
                    <Box component="code" sx={{ display: 'block', maxHeight: 130, overflow: 'auto', whiteSpace: 'pre-wrap' }}>
                      {row.literal}
                    </Box>
                  ) : '—'}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      {shown.length > pageSize && (
        <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
          <Typography variant="body2">{offset + 1}–{end} / {shown.length}</Typography>
          <Button disabled={!offset} onClick={() => setOffset(offset - pageSize)}>{t('prev')}</Button>
          <Button disabled={end >= shown.length} onClick={() => setOffset(end)}>{t('next')}</Button>
        </Stack>
      )}
      <Typography variant="body2" color="text.secondary">{t('exportHint')}</Typography>
      <Stack direction="row" gap={1} flexWrap="wrap">
        <Button variant="outlined" disabled={!counts.matched} onClick={copy}>{t('copy')}</Button>
        <Button variant="contained" onClick={download}>{t('download')}</Button>
      </Stack>
      {notice && <Typography role="status">{notice}</Typography>}
      {manual && (
        <TextField multiline maxRows={5} value={manual} label={t('manual')}
          InputProps={{ readOnly: true }} onFocus={event => event.target.select()} />
      )}
    </Stack>
  );
}

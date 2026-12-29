import {
  Alert, Box, Chip, Stack, Table, TableBody, TableCell, TableContainer, TableHead,
  TablePagination, TableRow, Typography
} from '@mui/material';
import { pageSize, statuses, type Reconciliation, type Status } from './reconcile';
import type { Filter, Page, PreviewRow } from './reconcile.worker';
import type { SheetInspection } from '../../../../features/file-center/checkSheets';
import { reasonLabel, statusLabel } from './wording';

export function Preview({ result, page, filter, index, busy, source, request, msg, language }: {
  result: Pick<Reconciliation, 'counts' | 'unresolved'>;
  page: Page; filter: Filter; index: number; busy: boolean; source: SheetInspection;
  request(filter: Filter, index: number): void; msg(cn: string, en: string): string; language: 0 | 1;
}) {
  // 金额容差下的相同状态只代表在阈值内；不能把金额有差的记录标为完全一致。
  const label = (status: Status) => {
    if (source.rules.tolerance !== undefined && status === 'same') return msg('阈值内', 'Within tolerance');
    if (source.rules.tolerance !== undefined && status === 'changed') return msg('超过阈值', 'Above tolerance');
    return statusLabel[status][language];
  };
  const format = (value: PreviewRow['keys'][number]) => {
    if (value.reason) return reasonLabel[value.reason][language];
    const types: Record<string, string> = {
      string: msg('文本', 'text'), number: msg('数字', 'number'), boolean: msg('布尔', 'boolean'), date: msg('日期', 'date')
    };
    return value.type === 'blank' ? msg('空值', 'Blank') : `${value.text} [${types[value.type]}]`;
  };
  const total = Object.values(result.counts).reduce((n, count) => n + count, 0);
  return (
    <Stack spacing={2} aria-busy={busy}>
      <Stack direction="row" flexWrap="wrap" gap={1} role="group" aria-label={msg('核对概况', 'Result summary')}>
        <Chip size="small" label={msg('全部 ', 'All ') + total} aria-pressed={filter === 'all'}
          variant={filter === 'all' ? 'filled' : 'outlined'} color={filter === 'all' ? 'primary' : 'default'}
          disabled={busy} onClick={() => request('all', 0)}/>
        {statuses.map(status => <Chip size="small" key={status} aria-pressed={filter === status}
          label={`${label(status)} ${result.counts[status]}`}
          variant={status === filter ? 'filled' : 'outlined'} color={status === filter ? 'primary' : 'default'}
          disabled={busy} onClick={() => request(filter === status ? 'all' : status, 0)} />)}
      </Stack>
      {result.unresolved.some(Boolean) && <Alert severity="warning">
        {msg(`关联键为空或异常：A 表 ${result.unresolved[0]} 行，B 表 ${result.unresolved[1]} 行。单侧结果只针对可识别的键，不代表另一表一定没有对应记录。`,
          `Unusable keys: ${result.unresolved[0]} rows in A and ${result.unresolved[1]} in B. One-sided results only compare known keys.`)}
      </Alert>}
      <Typography variant="body2" color="text.secondary">
        {msg('统计按键组；无可识别键的记录逐原行计算。预览会缩短长值和重复行号，导出不受筛选影响。',
          'Counts are by key group or by row for unusable keys. Preview abbreviates long values and repeated row references. Export includes all results.')}
      </Typography>
      <TableContainer sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
        <Table size="small" aria-label={msg('核对明细', 'Reconciliation details')} sx={{
          tableLayout: 'fixed',
          // 窄屏同条记录的状态、键、来源和例外必须一起读到，不横向藏起差异原因。
          '@media (max-width: 680px)': {
            '& thead': { position: 'absolute', clipPath: 'inset(50%)', width: 1, height: 1, overflow: 'hidden' },
            '& tbody': { display: 'block' },
            '& tr': { display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 0.75, p: 1.5 },
            '& tr + tr': { borderTop: 1, borderColor: 'divider' },
            '& td': { border: 0, p: 0, minWidth: 0 },
            '& td:first-child': { display: 'flex', alignItems: 'baseline', gap: 0.75 },
            '& td:nth-child(3)': { gridColumn: '1 / -1', display: 'flex', flexWrap: 'wrap', gap: 2, color: 'text.secondary' },
            '& td:last-child': { gridColumn: '1 / -1' }
          }
        }}>
          <TableHead><TableRow>
            <TableCell sx={{ width: '23%' }}>{msg('状态', 'Status')}</TableCell>
            <TableCell sx={{ width: '23%' }}>{msg('关联键', 'Key')}</TableCell>
            <TableCell sx={{ width: '20%' }}>{msg('原表行号', 'Source rows')}</TableCell>
            <TableCell>{msg('字段差异 / 复核原因', 'Differences / Review reasons')}</TableCell>
          </TableRow></TableHead>
          <TableBody>
            {page.rows.map(row => (
              <TableRow key={row.id} sx={{ '& td': { verticalAlign: 'top', overflowWrap: 'anywhere' } }}>
                <TableCell><Typography variant="body2" fontWeight={600}>{label(row.status)}</Typography>
                  <Typography variant="caption" color="text.secondary">#{row.id}</Typography></TableCell>
                <TableCell>{row.keys.map((value, i) => <Box key={i} sx={{ whiteSpace: 'pre-wrap' }}>{format(value)}</Box>)}</TableCell>
                <TableCell>{row.sources.map((item, side) => <Box key={side}>{side === 0 ? 'A' : 'B'} · {item.lines.map(line => {
                  const positions = source.origins[side]?.[line - 2];
                  return positions ? positions[0] + (positions.length > 1 ? msg(' 等 ' + positions.length + ' 处', ' + ' + (positions.length - 1)) : '') : line;
                }).join(', ') || '—'}
                  {item.count > item.lines.length && msg(` 等 ${item.count} 行`, ` … ${item.count} rows`)}</Box>)}</TableCell>
                <TableCell>
                  {row.reasons.length ? <Stack spacing={0.75}>
                    {row.reasons.map(reason => <Box key={reason}>{reasonLabel[reason][language]}</Box>)}
                    {row.notes.length > 0 && <Box component="details">
                      <Box component="summary" sx={{ cursor: 'pointer' }}>{msg('查看异常位置', 'Show affected cells')}</Box>
                      {row.notes.map((note, i) => <Box key={i}>{note.side === 0 ? 'A' : 'B'} · {note.line} · {note.label}: {reasonLabel[note.reason][language]}</Box>)}
                    </Box>}
                  </Stack>
                    : row.changes.length ? <Box component="details">
                      <Box component="summary" sx={{ cursor: 'pointer' }}>{msg(`${row.changes.length} 个字段变化`, `${row.changes.length} changed fields`)}</Box>
                      <Stack spacing={1} mt={1}>
                        {row.changes.map((change, i) => <Box key={i} sx={{ whiteSpace: 'pre-wrap' }}>
                          <strong>A · {change.aLabel}</strong><br />{format(change.a)}<br />
                          <strong>B · {change.bLabel}</strong><br />{format(change.b)}
                        </Box>)}
                      </Stack>
                    </Box> : '—'}
                </TableCell>
              </TableRow>
            ))}
            {!page.rows.length && <TableRow><TableCell colSpan={4} align="center">{msg('这个分类没有记录。', 'No records in this category.')}</TableCell></TableRow>}
          </TableBody>
        </Table>
      </TableContainer>
      {page.total > pageSize && <TablePagination
        component="div" count={page.total} page={index} rowsPerPage={pageSize} rowsPerPageOptions={[pageSize]}
        disabled={busy} onPageChange={(_, next) => request(filter, next)}
        labelDisplayedRows={({ from, to, count }) => msg(`${from}–${to} / 共 ${count} 项`, `${from}–${to} of ${count}`)}
        getItemAriaLabel={(type) => type === 'next' ? msg('下一页', 'Next page') : msg('上一页', 'Previous page')}
      />}
    </Stack>
  );
}

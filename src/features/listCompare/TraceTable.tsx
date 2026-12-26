import { Button, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import { useState } from 'react';
import type { ReportTable } from './report';

const perPage = 20;

/** 只渲染当前页。空侧用短横线占位，导出仍留空；原文保留首尾空白。 */
export default function TraceTable({ table, zh }: { table: ReportTable; zh: boolean }) {
  const [start, setStart] = useState(0);
  const total = table.rows.length;
  const end = Math.min(start + perPage, total);
  if (!total) return <Typography color="text.secondary">{zh ? '两份名单各自都没有重复项。' : 'Neither list contains duplicates.'}</Typography>;
  return (
    <Stack spacing={1}>
      <TableContainer role="region" aria-label={table.name} tabIndex={0} sx={{ maxHeight: 420 }}>
        <Table stickyHeader size="small" sx={{ '& td,& th': { minWidth: 80, maxWidth: 320, overflowWrap: 'anywhere' } }}>
          <TableHead>
            <TableRow>{table.headers.map(label => <TableCell scope="col" key={label}>{label}</TableCell>)}</TableRow>
          </TableHead>
          <TableBody>
            {table.rows.slice(start, end).map((row, i) => (
              <TableRow key={i}>
                {row.map((cell, c) => (
                  <TableCell key={c} translate="no"
                    sx={{ whiteSpace: 'pre-wrap', fontVariantNumeric: 'tabular-nums' }}>{cell ?? '—'}</TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      {total > perPage && (
        <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
          <Typography variant="body2">{start + 1}–{end} / {total}</Typography>
          <Button size="small" disabled={!start} onClick={() => setStart(start - perPage)}>{zh ? '上一页' : 'Previous'}</Button>
          <Button size="small" disabled={end >= total} onClick={() => setStart(end)}>{zh ? '下一页' : 'Next'}</Button>
        </Stack>
      )}
    </Stack>
  );
}

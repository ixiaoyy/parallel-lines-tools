import {
  Box, Button, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography
} from '@mui/material';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { previewValue, type SheetData } from './service';
import type { Note } from './review';

const pageSize = 10;

/** 分页仅影响屏幕显示。结果或规则变动时回到第一页，核对明细不会被截断。 */
export default function Preview({ sheet, title, notes }: { sheet: SheetData; title: string; notes?: Note[] }) {
  const { t } = useTranslation();
  const [offset, setOffset] = useState(0);
  const count = sheet.rows.length;
  const end = Math.min(offset + pageSize, count);
  return (
    <Box sx={{ minWidth: 0, maxWidth: '100%' }}>
      <Stack direction="row" flexWrap="wrap" gap={1} alignItems="center" mb={1}>
        <Typography component="h3" fontWeight={600} sx={{ flexGrow: 1 }}>{title}</Typography>
        {count > pageSize && (
          <>
            <Typography variant="body2">{t('excelMerge.page', { from: offset + 1, to: end, count })}</Typography>
            <Button size="small" disabled={!offset} onClick={() => setOffset(offset - pageSize)}>
              {t('excelMerge.prev')}
            </Button>
            <Button size="small" disabled={end >= count} onClick={() => setOffset(end)}>
              {t('excelMerge.next')}
            </Button>
          </>
        )}
      </Stack>
      <TableContainer tabIndex={0} role="region" aria-label={title}
        sx={{ overflowX: 'auto', maxWidth: '100%', maxHeight: 460 }}>
        <Table stickyHeader size="small" sx={{
          '& td, & th': { minWidth: 105, maxWidth: 310, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' },
          // 月报在窄屏逐条标出字段含义，原行与排除原因不再分处滚动区域两端。
          '.monthly-report &': {
            '@media (max-width: 700px)': {
              display: 'block',
              '& thead': { position:'absolute', clipPath:'inset(50%)', width:1, height:1, overflow:'hidden' },
              '& tbody': { display:'block' },
              '& tbody tr': { display:'grid', gridTemplateColumns:'repeat(2,minmax(0,1fr))', gap:1, p:1.5 },
              '& tbody tr + tr': { borderTop:1, borderColor:'divider' },
              '& tbody td': { minWidth:0, maxWidth:'none', p:0, border:0 },
              '& tbody td:last-child:nth-child(odd)': { gridColumn:'1/-1' },
              '& tbody td::before': { content:'attr(data-label)', display:'block', fontSize:12, color:'text.secondary' }
            }
          }
        }}>
          <TableHead>
            <TableRow>
              {sheet.headers.map((header, i) => <TableCell key={i} scope="col">{header}</TableCell>)}
            </TableRow>
          </TableHead>
          <TableBody>
            {sheet.rows.slice(offset, end).map((row, i) => (
              <TableRow key={i}>
                {row.map((cell, j) => {
                  // 核对表在原列前附加了原因、处理和来源行；页偏移只用于定位原记录。
                  const marked = notes?.[offset + i].differences?.has(j - 3);
                  return (
                    <TableCell key={j} data-label={sheet.headers[j]} sx={marked ? { bgcolor: 'action.selected', fontWeight: 700 } : {}}>
                      {previewValue(cell)}
                      {marked && cell && (
                        <Typography display="block" variant="caption" color="text.secondary">
                          {cell.dateFormat || t(typeof cell.value === 'number' ? 'excelMerge.numeric'
                            : typeof cell.value === 'boolean' ? 'excelMerge.logical' : 'excelMerge.text')}
                        </Typography>
                      )}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  );
}

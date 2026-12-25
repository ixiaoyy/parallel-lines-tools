import { useState } from 'react';
import { Box, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { SourceTable } from './service';

interface Props {
  tables: SourceTable[];
  mapping: string[][];
  onChange: (next: string[][]) => void;
  inspect?: boolean;
}

/** 按来源展示并修改列映射。只列实际表头，不猜测电话、地址等相似列是否等价。 */
export default function Mapping({ tables, mapping, onChange, inspect }: Props) {
  const { t } = useTranslation();
  const [index, setIndex] = useState(0);
  const options = [...new Set(tables.flatMap(table => table.headers))];
  const source = tables[index];
  return (
    <Box component="details" open={inspect || undefined} sx={{ '& > summary': { cursor: 'pointer', color: 'primary.main' } }}>
      <summary>{t('excelMerge.mapping')}</summary>
      <Stack spacing={1.5} sx={{ pt: 2 }}>
        <Typography variant="body2">{t('excelMerge.mapHint')}</Typography>
        <TextField select SelectProps={{ native: true }} size="small" label={t('excelMerge.file')}
          value={index} onChange={event => setIndex(Number(event.target.value))}>
          {tables.map((table, i) => <option key={i} value={i}>{table.filename}</option>)}
        </TextField>
        <Stack spacing={1.25} sx={{ maxHeight: 320, overflowY: 'auto', pt: 1 }}>
          {source.headers.map((header, c) => (
            <Stack key={c} direction="row" alignItems="center" spacing={1}>
              <Typography sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{header}</Typography>
              <span aria-hidden>→</span>
              <TextField size="small" select SelectProps={{ native: true }}
                inputProps={{ 'aria-label': t('excelMerge.target') + ': ' + header }}
                sx={{ width: '52%' }}
                value={mapping[index][c]}
                onChange={event => {
                  const next = [...mapping];
                  next[index] = [...mapping[index]];
                  next[index][c] = event.target.value;
                  onChange(next);
                }}>
                {options.map(name => <option value={name} key={name}>{name}</option>)}
              </TextField>
            </Stack>
          ))}
        </Stack>
      </Stack>
    </Box>
  );
}

import { useRef } from 'react';
import { Box, Button, IconButton, Paper, Stack, Tooltip, Typography } from '@mui/material';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ClearIcon from '@mui/icons-material/Clear';
import { useTranslation } from 'react-i18next';
import useFileDrop from '../../hooks/useFileDrop';

interface MultiPdfInputProps {
  rows: { id: number; name: string; detail: string; invalid: boolean }[];
  onAdd: (files: File[]) => void;
  onMove: (from: number, to: number) => void;
  onRemove: (index: number) => void;
  onClear: () => void;
}

const accept = ['application/pdf', '.pdf'];

/** 编号直接对应输出顺序；调序只移动清单，不使用可漂移的小数排序键。 */
export default function ToolMultiplePdfInput({
  rows, onAdd, onMove, onRemove, onClear
}: MultiPdfInputProps) {
  const { t } = useTranslation('pdf');
  const picker = useRef<HTMLInputElement>(null);
  const { isDragging, dropHandlers, addFiles } = useFileDrop({ accept, onFiles: onAdd });

  return (
    <Paper variant="outlined" {...dropHandlers} sx={{
      p: 2, borderColor: isDragging ? 'primary.main' : undefined,
      borderStyle: isDragging || !rows.length ? 'dashed' : 'solid'
    }}>
      <input
        ref={picker}
        hidden
        type="file"
        multiple
        accept={accept.join(',')}
        onChange={event => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          void addFiles(files);
        }}
      />
      <Stack component="ol" sx={{ p: 0, m: 0, listStyle: 'none', maxHeight: 460, overflowY: 'auto' }}>
        {rows.map(({ id, name, detail, invalid }, index) => (
          <Stack key={id} component="li" direction="row" alignItems="center" spacing={1}
            sx={{ py: 1.25, borderBottom: 1, borderColor: 'divider' }}>
            <Typography color="text.secondary" sx={{ minWidth: '2ch', fontVariantNumeric: 'tabular-nums' }}>
              {index + 1}
            </Typography>
            <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
              <Typography fontWeight={500}>{name}</Typography>
              <Typography variant="body2" color={invalid ? 'error.main' : 'text.secondary'}>{detail}</Typography>
            </Box>
            <Stack direction="row">
              <Tooltip title={t('pdfTask.moveUp')}>
                <span><IconButton disabled={!index} aria-label={t('pdfTask.moveUp') + ' ' + (index + 1)}
                  onClick={() => onMove(index, index - 1)}><ArrowUpwardIcon fontSize="small" /></IconButton></span>
              </Tooltip>
              <Tooltip title={t('pdfTask.moveDown')}>
                <span><IconButton disabled={index === rows.length - 1} aria-label={t('pdfTask.moveDown') + ' ' + (index + 1)}
                  onClick={() => onMove(index, index + 1)}><ArrowDownwardIcon fontSize="small" /></IconButton></span>
              </Tooltip>
              <Tooltip title={t('pdfTask.remove')}>
                <IconButton aria-label={t('pdfTask.remove') + ' ' + (index + 1)}
                  onClick={() => onRemove(index)}><ClearIcon fontSize="small" /></IconButton>
              </Tooltip>
            </Stack>
          </Stack>
        ))}
      </Stack>
      <Stack direction={rows.length ? 'row' : 'column'} gap={1} alignItems="center"
        sx={{ pt: rows.length ? 2 : 4, pb: rows.length ? 0 : 4 }}>
        <Button variant="outlined" onClick={() => picker.current?.click()}>
          {t(rows.length ? 'pdfTask.append' : 'pdfTask.add')}
        </Button>
        {rows.length ? (
          <Button onClick={onClear}>{t('pdfTask.clear')}</Button>
        ) : (
          <Typography color="text.secondary">{t('pdfTask.drop')}</Typography>
        )}
      </Stack>
    </Paper>
  );
}

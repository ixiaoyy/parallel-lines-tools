import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Box, Button, IconButton, Paper, Stack, Tooltip, Typography } from '@mui/material';
import Add from '@mui/icons-material/Add';
import ArrowDownward from '@mui/icons-material/ArrowDownward';
import ArrowUpward from '@mui/icons-material/ArrowUpward';
import Clear from '@mui/icons-material/Clear';
import FileUploadOutlined from '@mui/icons-material/FileUploadOutlined';
import OpenInNew from '@mui/icons-material/OpenInNew';
import PictureAsPdfOutlined from '@mui/icons-material/PictureAsPdfOutlined';
import { useTranslation } from 'react-i18next';
import useFileDrop from '../../hooks/useFileDrop';

type PdfRow = { id: number; file: File; detail: string; invalid: boolean; previewable: boolean };

interface PdfInputProps {
  rows: PdfRow[];
  multiple: boolean;
  onAdd: (files: File[]) => void;
  onMove: (from: number, to: number) => void;
  onRemove: (index: number) => void;
  onClear: () => void;
  children?: ReactNode;
}

const accept = ['application/pdf', '.pdf'];

/** 只有通过读取校验的 PDF 才提供本机链接；不嵌入阅读器，不提前渲染原件。 */
function Original({ file, compact }: { file: File; compact: boolean }) {
  const { t } = useTranslation('pdf');
  const [url, setUrl] = useState('');
  useEffect(() => {
    const source = file.type === 'application/pdf' ? file : file.slice(0, file.size, 'application/pdf');
    const data = URL.createObjectURL(source);
    setUrl(data);
    return () => URL.revokeObjectURL(data);
  }, [file]);
  const label = t('pdfTask.previewSource');
  const props = { href: url, target: '_blank', rel: 'noopener noreferrer', disabled: !url };
  return compact ? (
    <Tooltip title={label}>
      <IconButton component="a" {...props} aria-label={label + ' · ' + file.name}>
        <OpenInNew fontSize="small" />
      </IconButton>
    </Tooltip>
  ) : (
    <Button component="a" {...props} endIcon={<OpenInNew fontSize="small" />}>{label}</Button>
  );
}

/** PDF 专用选择区。拆分只换一份原件，合并追加到末尾，不接管页面的图片粘贴事件。 */
export default function ToolMultiplePdfInput({
  rows, multiple, onAdd, onMove, onRemove, onClear, children
}: PdfInputProps) {
  const { t } = useTranslation('pdf');
  const picker = useRef<HTMLInputElement>(null);
  const { isDragging, dropHandlers, addFiles } = useFileDrop({
    accept, onFiles: files => onAdd(multiple ? files : files.slice(0, 1))
  });
  const choose = () => picker.current?.click();

  return (
    <Paper variant="outlined" {...dropHandlers} sx={{
      p: { xs: 2, sm: 2.5 }, minWidth: 0, borderRadius: 3,
      borderColor: isDragging ? 'primary.main' : undefined,
      bgcolor: isDragging ? 'action.hover' : undefined
    }}>
      <input ref={picker} hidden type="file" multiple={multiple} accept={accept.join(',')}
        onChange={event => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          void addFiles(files);
        }}
      />
      <Stack direction="row" alignItems="center" gap={0.5} flexWrap="wrap" mb={1.5}>
        <Typography component="h2" fontSize={17} fontWeight={600} flexGrow={1}>
          {t(multiple ? 'pdfTask.order' : 'pdfTask.source')}
        </Typography>
        {!!rows.length && <>
          <Button startIcon={multiple ? <Add /> : <FileUploadOutlined />} onClick={choose}>
            {t(multiple ? 'pdfTask.append' : 'pdfTask.replace')}
          </Button>
          <Button color="inherit" onClick={onClear}>{t('pdfTask.clear')}</Button>
        </>}
      </Stack>
      {!rows.length ? (
        <Box component="button" type="button" onClick={choose}
          sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            p: 2, gap: 0.75, width: '100%', minHeight: { xs: 130, md: 196 }, cursor: 'pointer',
            border: '1px dashed', borderColor: 'primary.light', bgcolor: 'action.hover', borderRadius: 2,
            '&:hover, &:focus-visible': { borderColor: 'primary.main', bgcolor: 'action.selected' } }}>
          <FileUploadOutlined sx={{ fontSize: 32 }} color="primary" />
          <Typography component="span" fontWeight={600} color="primary">{t('pdfTask.add')}</Typography>
          <Typography component="span" variant="body2" color="text.secondary">
            {t(multiple ? 'pdfTask.drop' : 'pdfTask.dropOne')}
          </Typography>
        </Box>
      ) : (
        <Stack component="ol" sx={{ p: 0, m: 0, listStyle: 'none', maxHeight: multiple ? 430 : undefined, overflowY: 'auto' }}>
          {rows.map(({ id, file, detail, invalid, previewable }, index) => (
            <Box key={id} component="li" sx={{
              display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', py: 1.25,
              borderTop: 1, borderColor: 'divider', '&:focus-within': { bgcolor: 'action.hover' }
            }}>
              {multiple ? <Typography component="span" color="text.secondary" sx={{
                minWidth: '2ch', textAlign: 'center', fontVariantNumeric: 'tabular-nums'
              }}>{index + 1}</Typography> : <PictureAsPdfOutlined color="error" fontSize="large" />}
              <Box sx={{ flex: '1 1 155px', minWidth: 0, overflowWrap: 'anywhere' }}>
                <Typography fontWeight={600} fontSize={15}>{file.name}</Typography>
                <Typography variant="body2" role={invalid ? 'alert' : undefined}
                  color={invalid ? 'error.main' : 'text.secondary'}>{detail}</Typography>
              </Box>
              <Stack direction="row" alignItems="center" sx={{ ml: 'auto' }}>
                {previewable && <Original file={file} compact={multiple} />}
                {multiple && <>
                  <Tooltip title={t('pdfTask.moveUp')}>
                    <span><IconButton disabled={!index} aria-label={t('pdfTask.moveUp') + ' ' + (index + 1)}
                      onClick={() => onMove(index, index - 1)}><ArrowUpward fontSize="small" /></IconButton></span>
                  </Tooltip>
                  <Tooltip title={t('pdfTask.moveDown')}>
                    <span><IconButton disabled={index === rows.length - 1} aria-label={t('pdfTask.moveDown') + ' ' + (index + 1)}
                      onClick={() => onMove(index, index + 1)}><ArrowDownward fontSize="small" /></IconButton></span>
                  </Tooltip>
                  <Tooltip title={t('pdfTask.remove')}>
                    <IconButton aria-label={t('pdfTask.remove') + ' ' + (index + 1)}
                      onClick={() => onRemove(index)}><Clear fontSize="small" /></IconButton>
                  </Tooltip>
                </>}
              </Stack>
            </Box>
          ))}
        </Stack>
      )}
      {children}
    </Paper>
  );
}

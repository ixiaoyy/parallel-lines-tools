import { useState } from 'react';
import { Box, Button, IconButton, Stack, TextField, Tooltip, Typography } from '@mui/material';
import ChevronLeft from '@mui/icons-material/ChevronLeft';
import ChevronRight from '@mui/icons-material/ChevronRight';
import { useTranslation } from 'react-i18next';
import type { ToolComponentProps } from '@tools/defineTool';
import PdfExport from '../PdfExport';
import PdfWorkspace from '../PdfWorkspace';
import { usePdfTask } from '../usePdfTask';
import { deskPages, selection, togglePage, type Selection } from './selection';

const examples = ['1,5-8', '1,10', '3-7'];
const groupSize = 12;

/** 只画一组页码，不解码缩略图。手输范围定位到首选页，点选和翻组时留在当前组。 */
function PageChoice({ count, chosen, onChange }: {
  count: number; chosen?: Selection; onChange: (value: string) => void;
}) {
  const { t } = useTranslation('pdf');
  const [group, setGroup] = useState(() => Math.floor(((chosen?.ranges[0]?.[0] ?? 1) - 1) / groupSize));
  const first = group * groupSize + 1;
  const last = Math.min(count, first + groupSize - 1);
  return (
    <Box sx={{ borderTop: 1, borderColor: 'divider', pt: 1.5 }}>
      <Stack direction="row" alignItems="center" gap={0.5} mb={1}>
        <Typography variant="body2" fontWeight={600} sx={{ flex: 1 }}>{t('pdfTask.pick')}</Typography>
        {count > groupSize && <>
          <Typography variant="body2" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
            {first}–{last} / {count}
          </Typography>
          <Tooltip title={t('pdfTask.previous')}>
            <span><IconButton aria-label={t('pdfTask.previous')} disabled={!group}
              onClick={() => setGroup(group - 1)}><ChevronLeft /></IconButton></span>
          </Tooltip>
          <Tooltip title={t('pdfTask.next')}>
            <span><IconButton aria-label={t('pdfTask.next')} disabled={last === count}
              onClick={() => setGroup(group + 1)}><ChevronRight /></IconButton></span>
          </Tooltip>
        </>}
      </Stack>
      <Box sx={{ display: 'grid', gap: 0.75, gridTemplateColumns: {
        xs: 'repeat(4, minmax(0, 1fr))', sm: 'repeat(6, minmax(0, 1fr))'
      } }}>
        {Array.from({ length: last - first + 1 }, (_, offset) => {
          const page = first + offset;
          const selected = !!chosen?.ranges.some(([lo, hi]) => page >= lo && page <= hi);
          // 最后一页不能点成空字符串，否则会把单页提取悄悄变成全文导出。
          const only = selected && chosen?.count === 1;
          return (
            <Button key={page} aria-pressed={selected} aria-disabled={only}
              aria-label={t('pdfTask.page', { page })} variant={selected ? 'contained' : 'outlined'}
              color={selected ? 'primary' : 'inherit'} disableElevation
              sx={{ minWidth: 0, minHeight: 40, p: 0.5, borderRadius: 1.5,
                fontVariantNumeric: 'tabular-nums', borderColor: 'divider' }}
              onClick={() => { if (!only) onChange(togglePage(chosen, page)); }}>{page}</Button>
          );
        })}
      </Box>
    </Box>
  );
}

/** 核对原件后手动导出。工作台参数无效时，仍需手选范围或显式选择全部。 */
export default function SplitPdf({ title }: ToolComponentProps) {
  const { t } = useTranslation('pdf');
  const task = usePdfTask();
  const [preset] = useState(() => deskPages(window.location.hash));
  const [range, setRange] = useState(preset);
  const [anchor, setAnchor] = useState(0);
  const selectionResult = range === null ? 'invalidPreset' : selection(range, task.ready ? task.total : undefined);
  const chosen = typeof selectionResult === 'string' ? undefined : selectionResult;
  const all = range !== null && !range.trim();

  /** 不因重复选择或等价写法丢弃已生成的副本。真实页集变动才终止写出。 */
  function updateRange(value: string, typed = false) {
    if (value === range) return;
    const next = selection(value, task.ready ? task.total : undefined);
    if (!chosen || typeof next === 'string' || chosen.summary !== next.summary) task.invalidate();
    if (typed) setAnchor(current => current + 1);
    setRange(value);
  }

  return (
    <PdfWorkspace title={title} task={task} mode="extract"
      pages={task.ready && <PageChoice key={task.sources[0].id + ':' + anchor} count={task.total}
        chosen={all ? undefined : chosen} onChange={value => updateRange(value)} />}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
        <Typography component="h2" fontWeight={600} fontSize={17}>{t('pdfTask.output')}</Typography>
        <Button size="small" aria-pressed={all} variant={all ? 'outlined' : 'text'}
          onClick={() => updateRange('', true)}>{t('pdfTask.all')}</Button>
      </Stack>
      {preset && range === preset &&
        <Typography variant="body2" color="primary">{t('pdfTask.preset')}</Typography>}
      <TextField fullWidth size="small" label={t('pdfTask.range')} value={range ?? ''}
        onChange={event => updateRange(event.target.value, true)}
        placeholder={t('splitPdf.pageRangesPlaceholder')}
        error={!chosen}
        helperText={typeof selectionResult === 'string' ? t(`pdfTask.${selectionResult}` as const) : t('pdfTask.hint')}
      />
      {!task.ready && (
        <Stack id="examples" direction="row" alignItems="center" gap={0.75} flexWrap="wrap">
          <Typography variant="body2" color="text.secondary">{t('pdfTask.examples')}</Typography>
          {examples.map(example => (
            <Button key={example} variant="outlined" size="small" onClick={() => updateRange(example, true)}>
              {example}
            </Button>
          ))}
        </Stack>
      )}
      {chosen && task.ready && (
        <Typography role="status" fontWeight={600} sx={{ overflowWrap: 'anywhere' }}>
          {all ? t('pdfTask.fullSummary', { count: task.total })
            : t('pdfTask.rangeSummary', { range: chosen.summary, count: chosen.count })}
        </Typography>
      )}
      <PdfExport task={task} action="extract" count={chosen?.count ?? 0}
        onExport={() => { if (range !== null && chosen) task.extract(range); }} />
    </PdfWorkspace>
  );
}

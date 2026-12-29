import { useState } from 'react';
import {
  Alert, Box, Button, Divider, Paper, Stack, TextField, Typography
} from '@mui/material';
import type { DocumentText } from '../../../../features/documents/source';
import type { Change } from './compare';
import { citation, htmlReport, names, passageParts, warnings, type Batch } from './report';

const pageSize = 12;
const types = ['all', 'edit', 'delete', 'add'] as const;

/** 原文片段均由 React 按文本渲染；保留原文与引用，不能把文件内容直接作为 HTML。 */
function Passage({ doc, left, change, zh, normalize }: {
  doc: DocumentText; left: boolean; change: Change; zh: boolean; normalize: boolean
}) {
  const index = left ? change.before : change.after;
  if (index === undefined) return <Box aria-hidden sx={{ display: { xs: 'none', sm: 'block' } }} />;
  const block = doc.blocks[index];
  const label = left ? (zh ? '基准' : 'Reference') : (zh ? '对照' : 'Version');
  const parts = passageParts(change, block.text, left, normalize);
  const Mark = left ? 'del' : 'ins';
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography color="text.secondary" variant="body2">{label} · {citation(doc, block, zh)}</Typography>
      <Box translate="no" sx={{
        mt: 0.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 240, overflow: 'auto',
        '& del': { bgcolor: '#ffe4e6', color: '#881337' }, '& ins': { bgcolor: '#dcfce7', color: '#14532d' }
      }}>
        {parts.map((part, i) => part.changed ? <Mark key={i}>{part.text}</Mark> : part.text)}
      </Box>
    </Box>
  );
}

/** 选择版本和筛选只作用于屏幕，保存始终覆盖本次核对的所有版本及疑点。 */
export default function Differences({ batch, zh }: { batch: Batch; zh: boolean }) {
  const msg = (cn: string, en: string) => zh ? cn : en;
  const [index, setIndex] = useState(0);
  const [filter, setFilter] = useState<typeof types[number]>('all');
  const [start, setStart] = useState(0);
  const [failed, setFailed] = useState(false);
  const { docs, results } = batch;
  const current = results[index];
  const counts = { all: current.changes.length, edit: 0, add: 0, delete: 0 };
  current.changes.forEach(change => counts[change.type]++);
  const rows = filter === 'all' ? current.changes : current.changes.filter(item => item.type === filter);
  const end = Math.min(start + pageSize, rows.length);

  function download() {
    try {
      const file = new Blob([htmlReport(batch, zh)], { type: 'text/html;charset=utf-8' });
      const href = URL.createObjectURL(file);
      window.setTimeout(() => URL.revokeObjectURL(href), 30000);
      const anchor = document.createElement('a');
      anchor.href = href;
      anchor.download = msg('文档比对报告.html', 'document-comparison.html');
      anchor.click();
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }

  return (
    <Paper variant="outlined" sx={{ p: { xs: 1.5, sm: 2.5 }, minWidth: 0 }}>
      <Stack spacing={2}>
        <Stack direction="row" alignItems="center" gap={1.5} flexWrap="wrap">
          <Typography component="h2" variant="h6" sx={{ flexGrow: 1 }}>{msg('比对结果', 'Comparison')}</Typography>
          <Button variant="outlined" onClick={download}>{msg('下载所有版本报告 · HTML', 'Download all versions · HTML')}</Button>
        </Stack>
        {failed && <Alert severity="error">{msg('未能生成报告，请分批处理。', 'Could not create the report. Try smaller batches.')}</Alert>}
        {docs.map((doc, i) => {
          const notes = warnings(doc, zh);
          return notes.length ? (
            <Alert severity="warning" key={i} sx={{ overflowWrap: 'anywhere' }}>
              {batch.order?.[i] ?? i + 1}. {doc.name} · {notes.join(' · ')}
            </Alert>
          ) : null;
        })}
        <TextField select label={msg('对照版本', 'Version')} size="small"
          SelectProps={{ native: true }} value={index}
          onChange={event => { setIndex(Number(event.target.value)); setFilter('all'); setStart(0); }}>
          {results.map((result, i) => (
            <option key={i} value={i}>{batch.order?.[i+1] ?? i + 2}. {docs[i + 1].name} · {result.changes.length} {msg('处差异', 'differences')}</option>
          ))}
        </TextField>
        <Typography role="status" variant="body2" sx={{ overflowWrap: 'anywhere' }}>
          {msg('基准', 'Reference')} {batch.order?.[0] ?? 1}. {docs[0].name} · {current.equal} {msg('个相同文字单元', 'unchanged text units')}
        </Typography>
        <Stack direction="row" gap={1} flexWrap="wrap">
          {types.map(type => (
            <Button size="small" key={type} disabled={!counts[type] && type !== 'all'}
              aria-pressed={filter === type} variant={filter === type ? 'contained' : 'outlined'}
              onClick={() => { setFilter(type); setStart(0); }}>
              {type === 'all' ? msg('全部', 'All') : names[type][zh ? 0 : 1]} · {counts[type]}
            </Button>
          ))}
        </Stack>
        {!rows.length && <Alert severity="info">{msg('已读取的正文未见差异。请另行核对图片、版式和未读页。', 'No changes found in extracted text. Review images, layout and unread pages separately.')}</Alert>}
        {rows.slice(start, end).map((change, i) => (
          <Stack key={start + i} component="article" spacing={1}>
            <Divider />
            <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
              <Typography component="h3" fontWeight={600}>{names[change.type][zh ? 0 : 1]}</Typography>
              {change.uncertain && <Typography variant="body2" color="warning.main">
                {msg('需复核 · 段落对应或细节不确定', 'Review alignment or details')}
              </Typography>}
            </Stack>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5 }}>
              <Passage doc={docs[0]} change={change} zh={zh} left normalize={batch.normalize} />
              <Passage doc={docs[index + 1]} change={change} zh={zh} left={false} normalize={batch.normalize} />
            </Box>
          </Stack>
        ))}
        {rows.length > pageSize && (
          <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
            <Typography variant="body2">{start + 1}–{end} / {rows.length}</Typography>
            <Button disabled={!start} onClick={() => setStart(start - pageSize)}>{msg('上一页', 'Back')}</Button>
            <Button disabled={end >= rows.length} onClick={() => setStart(end)}>{msg('下一页', 'Next')}</Button>
          </Stack>
        )}
      </Stack>
    </Paper>
  );
}

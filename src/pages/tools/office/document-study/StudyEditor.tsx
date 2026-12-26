import { useMemo, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, Paper, Stack, TextField, Typography
} from '@mui/material';
import type { DocumentText } from '../../../../features/documents/source';
import { batchLimit, location, safeText, segmentsOf, type Segment } from '../../../../features/documents/segments';
import { warnings } from '../../../../features/documents/references';
import { useDocumentReview } from '../../../../features/documents/useDocumentReview';
import { downloadPersonalExcerpts } from '../../../../features/documents/personalExcerpts';
import { nextBatch, orderedGroups, packet, parseReply, report, type Group, type Mode, type Payload } from './model';

const pageSize = 6;

/** 批次覆盖范围和人工核对分别记录。继续下一批只准备待发送段落，不自动调用模型。 */
export default function StudyEditor({ doc, initial, zh }: { doc: DocumentText; initial: Mode; zh: boolean }) {
  const msg = (cn: string, en: string) => zh ? cn : en;
  const segments = useMemo(() => segmentsOf(doc), [doc]);
  const notes = warnings(doc, zh);
  const [mode, setMode] = useState(initial);
  const [groups, setGroups] = useState<Group[]>([]);
  const [checked, setChecked] = useState(new Set<number>());
  const [verified, setVerified] = useState(new Set<string>());
  const [start, setStart] = useState(0);
  const [jump, setJump] = useState('');
  const [resultPage, setResultPage] = useState(0);
  const [original, setOriginal] = useState<Segment>();
  const [shared, setShared] = useState(false);
  const [partialOk, setPartialOk] = useState(false);
  const [failure, setFailure] = useState(false);
  const done = new Set(groups.flatMap(group => group.ids));

  const channel = useDocumentReview('study', (text, data: Payload) => parseReply(text, data), group => {
    setGroups(previous => [...previous, group]);
    setResultPage(orderedGroups([...groups, group]).indexOf(group));
    setChecked(new Set());
    setShared(false);
    setPartialOk(false);
  });

  const selected = [...checked].sort((a, b) => a - b).map(id => segments[id - 1]);
  const request = packet(mode, selected);
  const next = nextBatch(segments, done, mode, start);
  const blocked = channel.waiting || channel.locked;
  const partial = done.size < segments.length || verified.size < groups.reduce((n, g) => n + g.points.length, 0) || !!notes.length;
  const current = orderedGroups(groups)[resultPage];
  const jumpTo = Number(jump);
  const status = {
    idle: '', opening: msg('正在打开工作台…', 'Opening Desk…'),
    review: msg('请在工作台再次核对发送内容与额度，尚未提交模型。', 'Review the text and charges in Desk. Nothing sent to the model yet.'),
    submitted: msg('等待返回，请勿重复提交。', 'Waiting. Do not resubmit.'),
    received: msg('已带回本批结果，核对每条引用后再勾选采用。', 'Review the citations before including points.'),
    closed: msg('连接已关闭。先前完成的批次仍在。', 'Connection closed. Previous batches are retained.'),
    unavailable: msg('没有连上工作台，请检查弹窗权限与两站版本。', 'Could not connect to Desk. Check pop-up permissions and versions.'),
    unknown: msg('请求可能已提交。本次文档已停止 AI 请求，请先核对钱包；已有结果仍可导出。', 'The request may have been sent. AI is locked for this document. Check your wallet. Existing notes can still be exported.')
  }[channel.state];

  function selection(ids: Set<number>) {
    setChecked(ids);
    setShared(false);
  }

  /** 始终按原文顺序组织已核对要点，既不导出未采用草稿，也不把部分处理写成全文总结。 */
  function save() {
    if (!verified.size || (partial && !partialOk)) return;
    try {
      const blob = new Blob([report(doc, segments, groups, verified, mode, zh)], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      const a = document.createElement('a');
      a.href = url;
      a.download = mode === 'summary' ? 'document-summary.html' : 'study-outline.html';
      a.click();
      setFailure(false);
    } catch { setFailure(true); }
  }

  return (
    <Stack spacing={2}>
      {notes.map(note => <Alert severity="warning" key={note}>{note}</Alert>)}
      <Paper variant="outlined" sx={{ p: { xs: 1.5, sm: 2.5 }, minWidth: 0 }}>
        <Stack spacing={1.5}>
          <Typography component="h2" variant="h6">{msg('选择要处理的正文', 'Choose source segments')}</Typography>
          <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
            <TextField select size="small" value={mode} label={msg('输出类型', 'Output')}
              disabled={blocked || groups.length > 0} SelectProps={{ native: true }} onChange={event => {
                setMode(event.target.value as Mode); setShared(false);
              }}>
              <option value="summary">{msg('文档总结', 'Summary')}</option>
              <option value="outline">{msg('学习提纲', 'Study outline')}</option>
            </TextField>
            <Button variant="outlined" disabled={blocked || !next.length}
              onClick={() => selection(new Set(next.map(segment => segment.id)))}>
              {msg('从此处选下一批未处理段', 'Select next unread batch here')}
            </Button>
          </Stack>
          <Typography role="status" fontWeight={600}>
            {msg('已处理', 'Processed')} {done.size} / {segments.length} · {msg('已选', 'Selected')} {checked.size} / {batchLimit}
          </Typography>
          {!!selected.length && <Typography variant="body2" color="text.secondary">
            {msg('已选段号：', 'Selected segment IDs: ')}{selected.map(seg => seg.id).join('、')}
          </Typography>}
          <Typography variant="body2" color="text.secondary">
            {msg('按原文分批，最多选 6 段。未处理的范围不会被当成已总结。选段会发送到主站确认页，只有主站再次确认才调用模型并使用本人额度。',
              'Choose up to six segments. Unprocessed ranges are not summarized. Selected text is handed to Desk for review; the model uses your balance only after separate confirmation.')}
          </Typography>
          <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
            <Typography variant="body2">{start + 1}–{Math.min(start + pageSize, segments.length)} / {segments.length}</Typography>
            <Button disabled={!start} onClick={() => setStart(start - pageSize)}>{msg('上一页', 'Previous')}</Button>
            <Button disabled={start + pageSize >= segments.length} onClick={() => setStart(start + pageSize)}>{msg('下一页', 'Next')}</Button>
            <TextField type="number" size="small" label={msg('段号', 'Segment')} value={jump}
              sx={{ width: 104 }} onChange={event => setJump(event.target.value)} />
            <Button disabled={!Number.isSafeInteger(jumpTo) || jumpTo < 1 || jumpTo > segments.length}
              onClick={() => setStart(Math.floor((jumpTo - 1) / pageSize) * pageSize)}>{msg('定位', 'Jump')}</Button>
          </Stack>
          {segments.slice(start, start + pageSize).map(segment => (
            <Box key={segment.id} sx={{ borderTop: 1, borderColor: 'divider', pt: 1 }}>
              <FormControlLabel label={segment.id + ' · ' + location(doc, segment, zh) +
                (done.has(segment.id) ? msg(' · 已处理',' · Processed') : '')}
                control={<Checkbox checked={checked.has(segment.id)} disabled={blocked || done.has(segment.id) ||
                  !safeText(segment.text) || (!checked.has(segment.id) && checked.size >= batchLimit)} onChange={(_, on) => {
                  const ids = new Set(checked);
                  if (on) ids.add(segment.id); else ids.delete(segment.id);
                  selection(ids);
                }} />} />
              <Box translate="no" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 136, overflowY: 'auto', px: 1 }}>
                {segment.text}
              </Box>
            </Box>
          ))}
          {!!checked.size && !request && <Alert severity="warning">{msg('本批选段超过发送长度，请少选几段。', 'Select fewer segments to fit the request limit.')}</Alert>}
          <FormControlLabel control={<Checkbox checked={shared} disabled={!request || blocked}
            onChange={(_, value) => setShared(value)} />}
            label={msg('确认有权将所选原文交给工作台核对', 'I can share the selected source text with Desk')} />
          <Stack direction="row" gap={1} flexWrap="wrap">
            <Button variant="contained" disabled={!shared || !request || blocked} onClick={() => request && channel.open(request)}>
              {msg('前往工作台核对本批', 'Review this batch in Desk')}
            </Button>
            <Button variant="outlined" disabled={!selected.length || channel.waiting}
              onClick={() => downloadPersonalExcerpts(doc, selected)}>
              {msg('下载所选摘录（工作台提问）', 'Download selected excerpts for Desk')}
            </Button>
            {!!checked.size && <Button disabled={blocked} onClick={() => selection(new Set())}>{msg('清除所选', 'Clear selection')}</Button>}
            {channel.waiting && <Button onClick={channel.cancel}>{msg('取消连接', 'Disconnect')}</Button>}
          </Stack>
          {!!selected.length && <Typography variant="body2" color="text.secondary">
            {msg('摘录文件只包含所选文字和原位置，可在工作台导入，不会调用模型。', 'The local file contains only selected text and source locations. Import it in Desk without calling a model.')}
          </Typography>}
          {status && <Alert severity={channel.locked || channel.state === 'unavailable' ? 'warning' : 'info'}>{status}</Alert>}
        </Stack>
      </Paper>
      {current && <Paper variant="outlined" sx={{ p: { xs: 1.5, sm: 2.5 }, minWidth: 0 }}>
        <Stack spacing={1.5}>
          <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
            <Typography component="h2" variant="h6" sx={{ flexGrow: 1 }}>{msg('核对要点与原文', 'Review notes and sources')}</Typography>
            <Typography variant="body2">{resultPage + 1} / {groups.length}</Typography>
            <Button disabled={!resultPage} onClick={() => setResultPage(i => i - 1)}>{msg('前一批', 'Previous batch')}</Button>
            <Button disabled={resultPage + 1 >= groups.length} onClick={() => setResultPage(i => i + 1)}>{msg('后一批', 'Next batch')}</Button>
          </Stack>
          <Typography variant="body2">{msg('本批段号', 'Batch segments')} {current.ids.join('、')}</Typography>
          {!current.points.length && <Alert severity="info">{msg('本批没有可采用的要点。', 'No points were returned for this batch.')}</Alert>}
          {current.points.map((point, i) => {
            const key = current.ids[0] + ':' + i;
            return <Box component="article" key={key} sx={{ pt: 1.25, borderTop: 1, borderColor: 'divider', overflowWrap: 'anywhere' }}>
              <Typography component="h3" variant="subtitle1" fontWeight={600}>{point.title}</Typography>
              <Typography sx={{ whiteSpace: 'pre-wrap' }}>{point.text}</Typography>
              <Stack direction="row" gap={0.5} flexWrap="wrap">
                {point.refs.map(id => <Button key={id} size="small" onClick={() => setOriginal(segments[id - 1])}>
                  {msg('原文', 'Source')} {id} · {location(doc, segments[id - 1], zh)}
                </Button>)}
              </Stack>
              <FormControlLabel control={<Checkbox checked={verified.has(key)} onChange={(_, on) => {
                const next = new Set(verified);
                if (on) next.add(key); else next.delete(key);
                setVerified(next); setPartialOk(false);
              }} />} label={msg('已对照原文，纳入报告', 'Reviewed against source; include in report')} />
            </Box>;
          })}
          {partial && <FormControlLabel control={<Checkbox checked={partialOk} onChange={(_, on) => setPartialOk(on)} />}
            label={msg('确认导出当前已核对的要点，保留覆盖范围与读取提示', 'Export only the reviewed points with coverage and reading notes')} />}
          <Button variant="contained" disabled={!verified.size || (partial && !partialOk)} onClick={save}>
            {msg('下载带原文引用的报告', 'Download report with sources')}
          </Button>
          {failure && <Alert severity="error">{msg('报告生成失败，请缩小范围后重试。', 'Could not create report. Try a smaller range.')}</Alert>}
        </Stack>
      </Paper>}
      <Dialog open={!!original} onClose={() => setOriginal(undefined)} fullWidth>
        <DialogTitle>{original && location(doc, original, zh)}</DialogTitle>
        <DialogContent><Box sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{original?.text}</Box></DialogContent>
        <DialogActions><Button onClick={() => setOriginal(undefined)}>{msg('关闭原文', 'Close source')}</Button></DialogActions>
      </Dialog>
    </Stack>
  );
}

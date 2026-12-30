import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, Paper, Stack, TextField, Typography } from '@mui/material';
import type { DocumentText } from '../../../../features/documents/source';
import { warnings } from '../../../../features/documents/references';
import { convertInWorker } from '../../converters/markdown-to-docx/client';
import { DOCX_MIME, validateMarkdown } from '../../converters/markdown-to-docx/types';
import { batchLimit, exportText, languages, location, packet, safeText, segmentsOf, type Draft, type Language } from './model';
import { useTranslationReview } from './useTranslationReview';

const pageSize = 6;

/** 独立编辑译文与审核标记。只有明确完成核对的段落才能进入排版副本。 */
export default function TranslationEditor({ doc, zh, target, initialBilingual, scope, deliver }: {
  doc: DocumentText; zh: boolean; target: Language | ''; initialBilingual: boolean; scope?: string; deliver: (file: File) => void
}) {
  const msg = (cn: string, en: string) => zh ? cn : en;
  const [language, setLanguage] = useState(target);
  const [drafts, setDrafts] = useState(new Map<number, Draft>());
  const [selected, setSelected] = useState(new Set<number>());
  const [page, setPage] = useState(0);
  const [bilingual, setBilingual] = useState(initialBilingual);
  const [ack, setAck] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const job = useRef<AbortController>();
  const attempt = useRef<number[]>([]);
  const [failed, setFailed] = useState(new Set<number>());
  const segments = useMemo(() => segmentsOf(doc), [doc]);
  const chosen = segments.filter(segment => selected.has(segment.id));
  const batch = language ? packet(language, chosen) : null;
  const notes = warnings(doc, zh);
  // 按所有页的实际内容锁定语言。清空后仍有编辑记录，不能用 Map 的大小判断是否有译文。
  const entries = [...drafts.values()];
  const hasTranslation = entries.some(draft => draft.text.trim());
  const count = entries.filter(draft => draft.reviewed).length;
  const partial = count !== segments.length || notes.length > 0 || failed.size > 0;
  const start = page * pageSize;
  const end = Math.min(start + pageSize, segments.length);

  const handoff = useTranslationReview(values => {
    setDrafts(previous => new Map([...previous, ...values]));
    setFailed(previous => new Set([...previous].filter(id=>!values.has(id))));
    setSelected(new Set());
    setAck(false);
  });
  // 取消预览不算失败；只有可能已提交却未带回的批次才记录原段落，不覆盖此前的人工译文。
  useEffect(() => {
    if (handoff.state==='unknown') {
      setFailed(previous => new Set([...previous, ...attempt.current]));
      setAck(false);
    }
  }, [handoff.state]);
  useEffect(() => () => job.current?.abort(), []);
  const disabled = handoff.waiting || saving;
  const status = {
    idle: '',
    opening: msg('正在打开主站确认页…', 'Opening Desk…'),
    review: msg('请在工作台核对发送内容和额度。尚未提交模型。', 'Review the contents and charges in Desk. No model request yet.'),
    submitted: msg('等待工作台返回，请勿重复提交。', 'Waiting for Desk. Do not resubmit.'),
    received: hasTranslation ? msg('译文已带回，仍是草稿。核对每段后再导出。', 'Drafts received. Review them before exporting.') : '',
    closed: msg('已关闭连接。原文及已有译文保留。', 'Connection closed. Your text and drafts are retained.'),
    unavailable: msg('没有连上工作台。请检查弹窗权限和两站版本，也可手动填译文。', 'Could not reach Desk. Check pop-up permissions or enter translations manually.'),
    unknown: msg('本次请求可能已提交。已停止此文档的 AI 提交，请先核对钱包。仍可手工编辑和导出。', 'The request may have been submitted. AI is locked for this document. Check your wallet. Manual editing and export still work.')
  }[handoff.state];

  function edit(id: number, next: Draft) {
    setDrafts(previous => new Map(previous).set(id, next));
    setAck(false);
    setError('');
    if (next.text.trim()) setFailed(previous => new Set([...previous].filter(value=>value!==id)));
    // 非空译文不再自动送去重译，避免覆盖已手填内容。
    if (next.text.trim()) setSelected(previous => {
      if (!previous.has(id)) return previous;
      const nextSet = new Set(previous);
      nextSet.delete(id);
      return nextSet;
    });
  }

  /** 排版在浏览器 Worker 完成；撤下文档或卸载时取消，绝不自动生成下一批译文。 */
  async function save() {
    if (job.current || !language || !count || (partial && !ack) || handoff.waiting) return;
    const request = new AbortController();
    job.current = request;
    setSaving(true);
    setError('');
    try {
      const content = exportText(doc, segments, drafts, language, bilingual, zh, { scope, failed });
      validateMarkdown(content);
      const bytes = await convertInWorker(content, 'sans', request.signal);
      if (request.signal.aborted) return;
      const file = new File([bytes], (zh ? '译文核对稿' : 'reviewed-translation') + '-' + language + '.docx', { type: DOCX_MIME });
      deliver(file);
      const url = URL.createObjectURL(file);
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      link.click();
    } catch (cause) {
      if (!request.signal.aborted) setError(cause instanceof Error && cause.message === 'tooLarge'
        ? msg('排版超过 10 万字符。请导出仅译文，或拆分原件分批处理。', 'Layout exceeds 100,000 characters. Export translation only or split the source.')
        : msg('排版未完成，已有译文仍可编辑。', 'Could not create the copy. Your drafts remain editable.'));
    } finally {
      job.current = undefined;
      if (!request.signal.aborted) setSaving(false);
    }
  }

  return (
    <Stack spacing={2}>
      {notes.map(note => <Alert severity="warning" key={note}>{note}</Alert>)}
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack spacing={1.5}>
          <Stack direction={{ xs: 'column', sm: 'row' }} gap={1.5} alignItems={{ sm: 'center' }}>
            <TextField select size="small" label={msg('目标语言', 'Target language')} value={language} disabled={disabled || hasTranslation}
              SelectProps={{ native: true }} onChange={e => setLanguage(e.target.value as Language | '')}>
              <option value="" disabled>{msg('选择语言','Choose a language')}</option>
              {Object.entries(languages).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </TextField>
            {hasTranslation && <Typography variant="body2" color="text.secondary">
              {msg('已有译文，目标语言已锁定。清空所有段落的译文后可切换。', 'The target language is locked until all translations are cleared.')}
            </Typography>}
          </Stack>
          <Typography role="status" fontWeight={600}>
            {msg('已核对', 'Reviewed')} {count} / {segments.length} · {msg('已选', 'Selected')} {chosen.length} / {batchLimit}
          </Typography>
          {scope && <Typography variant="body2">{scope}</Typography>}
          <Typography color="text.secondary" variant="body2">
            {msg('可直接填写译文，或勾选待译段落。在主站另行确认后，才会把选中的原文发给默认模型，按本人额度计费。导出不收费。',
              'Write translations yourself or select source segments. Only a separate confirmation in Desk sends them to its default model using your balance. Export is free.')}
          </Typography>
          {language && chosen.length > 0 && !batch && <Alert severity="warning">{msg('选中段落超过本次发送上限，请少选几段。', 'Select fewer segments to fit the request limit.')}</Alert>}
          <Stack direction="row" gap={1} flexWrap="wrap">
            <Button variant="outlined" disabled={!batch || disabled || handoff.locked} onClick={() => {
              if (!batch) return;
              attempt.current = batch.items.map(item=>item.id);
              handoff.open(batch);
            }}>
              {msg('前往工作台核对所选原文', 'Review selected text in Desk')}
            </Button>
            {handoff.waiting && <Button onClick={handoff.cancel}>{msg('取消连接', 'Disconnect')}</Button>}
          </Stack>
          {status && <Alert severity={handoff.locked || handoff.state === 'unavailable' ? 'warning' : 'info'}>{status}</Alert>}
        </Stack>
      </Paper>
      {segments.slice(start, end).map(segment => {
        const draft = drafts.get(segment.id);
        return (
          <Paper component="article" key={segment.id} variant="outlined" sx={{ p: { xs: 1.5, sm: 2 } }}>
            <Stack spacing={1.25}>
              <Typography component="h3" fontWeight={600}>{location(doc, segment, zh)}</Typography>
              <Typography variant="body2" color="text.secondary">{failed.has(segment.id)
                ? draft?.text.trim() ? msg('未带回新译文 · 已保留旧译文','No new translation returned · Previous version retained')
                  : msg('未带回译文','No translation returned')
                : draft?.reviewed ? msg('已核对','Reviewed') : draft?.text.trim() ? msg('未核对','Unreviewed') : msg('未译','Untranslated')}</Typography>
              <Box translate="no" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 180, overflowY: 'auto',
                bgcolor: 'action.hover', p: 1.25, borderRadius: 1 }}>{segment.text}</Box>
              <FormControlLabel control={<Checkbox checked={selected.has(segment.id)}
                disabled={!language || disabled || handoff.locked || (!selected.has(segment.id) && selected.size >= batchLimit)}
                onChange={(_, on) => {
                  const next = new Set(selected);
                  if (on) next.add(segment.id); else next.delete(segment.id);
                  setSelected(next);
                }} />} label={draft?.text.trim() ? msg('选此段请求重译','Request a new translation for this segment') :
                  msg('选此段请求翻译', 'Request translation for this segment')} />
              <TextField fullWidth label={msg('译文', 'Translation') + ' ' + segment.id} multiline minRows={2} maxRows={8}
                value={draft?.text ?? ''} disabled={!language || disabled} inputProps={{ maxLength: 3600 }}
                onChange={event => edit(segment.id, { text: event.target.value, reviewed: false })} />
              <FormControlLabel control={<Checkbox checked={!!draft?.reviewed} disabled={disabled || !draft || !safeText(draft.text)}
                onChange={(_, checked) => draft && edit(segment.id, { ...draft, reviewed: checked })} />}
                label={msg('此段译文已核对', 'This translation is reviewed')} />
            </Stack>
          </Paper>
        );
      })}
      {segments.length > pageSize && <Stack direction="row" gap={1} alignItems="center">
        <Typography variant="body2">{start + 1}–{end} / {segments.length}</Typography>
        <Button disabled={!page} onClick={() => setPage(page - 1)}>{msg('上一页', 'Previous')}</Button>
        <Button disabled={end >= segments.length} onClick={() => setPage(page + 1)}>{msg('下一页', 'Next')}</Button>
      </Stack>}
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack spacing={1.25}>
          <Typography component="h2" variant="h6">{msg('排版与另存', 'Layout and export')}</Typography>
          <TextField select size="small" label={msg('排版方式', 'Layout')} value={bilingual ? 'both' : 'translation'} disabled={saving}
            SelectProps={{ native: true }} onChange={event => setBilingual(event.target.value === 'both')}>
            <option value="both">{msg('原文与译文逐段对照', 'Bilingual, by segment')}</option>
            <option value="translation">{msg('仅译文，保留来源', 'Translation and references only')}</option>
          </TextField>
          <Typography variant="body2" color="text.secondary">
            {msg('生成新的 DOCX，保留页码或段落引用，不恢复原件版式。只输出已核对的译文段落。', 'Create a separate DOCX with source references. Original layout is not reproduced. Only reviewed segments are included.')}
          </Typography>
          {partial && <FormControlLabel control={<Checkbox checked={ack} onChange={(_, value) => setAck(value)} disabled={disabled} />}
            label={msg('确认按当前进度导出，并保留缺失或读取提示', 'Export the reviewed portion with coverage and reading notes')} />}
          <Button variant="contained" disabled={!count || disabled || (partial && !ack)} onClick={save}>
            {saving ? msg('正在排版…', 'Building…') : msg('下载 Word 副本', 'Download Word copy')}
          </Button>
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </Paper>
    </Stack>
  );
}

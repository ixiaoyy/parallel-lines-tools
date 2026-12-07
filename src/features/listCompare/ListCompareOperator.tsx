import {
  Alert, Box, Button, Checkbox, FormControlLabel, Stack, TextField, Typography
} from '@mui/material';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  LIST_COMPARE_MAX_CHARS, SAMPLE_LIST_A, SAMPLE_LIST_B, compareNameLists,
  explainCompareFailure, summarizeList, toClipboardText, toDownloadText,
  type CompareFailure, type CompareResult
} from './compare';

/** Excel 工作区的两列比对面板：仅在浏览器处理；修改输入后保留并标记上次结果。 */
export default function ListCompareOperator() {
  const { i18n } = useTranslation('translation');
  const zh = (i18n.resolvedLanguage ?? i18n.language ?? 'zh').startsWith('zh');
  const msg = (cn: string, en: string) => zh ? cn : en;
  const titleId = useId();
  const [listA, setListA] = useState('');
  const [listB, setListB] = useState('');
  const [dedupe, setDedupe] = useState(false);
  const [ignoreCase, setIgnoreCase] = useState(false);
  const [outcome, setOutcome] = useState<CompareResult | null>(null);
  const [stale, setStale] = useState(false);
  const [status, setStatus] = useState('');
  const outcomeRef = useRef<HTMLElement | null>(null);
  const downloads = useRef(new Map<string, number>());
  useEffect(() => {
    const urls = downloads.current;
    return () => {
      for (const [url, timer] of urls) {
        window.clearTimeout(timer);
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);
  useEffect(() => {
    if (outcome) outcomeRef.current?.focus();
  }, [outcome]);
  const summaries = useMemo(() => [listA, listB].map((list) =>
    list.length > LIST_COMPARE_MAX_CHARS ? null : summarizeList(list, { dedupe, ignoreCase })
  ), [listA, listB, dedupe, ignoreCase]);

  const change = () => {
    setStale(true);
    setStatus('');
  };
  const reset = (example: boolean) => {
    setListA(example ? SAMPLE_LIST_A : '');
    setListB(example ? SAMPLE_LIST_B : '');
    setOutcome(null);
    setStatus('');
  };
  const describeError = (failure: CompareFailure) => {
    if (zh) return explainCompareFailure(failure);
    if (failure.reason === 'too-large') return `List ${failure.side} exceeds ${LIST_COMPARE_MAX_CHARS} characters. Compare in smaller batches.`;
    if (failure.reason === 'too-many') return `List ${failure.side} has ${failure.count} entries. Compare at most ${failure.limit} entries per list.`;
    return failure.side === 'both'
      ? 'Enter at least one item in each list, or try the example.'
      : `List ${failure.side} has no entries. Blank lines are ignored.`;
  };
  const result = outcome?.ok ? outcome : null;
  const groups = result ? [
    { key: 'both', title: msg('两边都有', 'In both'), lines: result.both },
    { key: 'only-a', title: msg('仅 A 有', 'Only in A'), lines: result.onlyA },
    { key: 'only-b', title: msg('仅 B 有', 'Only in B'), lines: result.onlyB }
  ] : [];

  /** 剪贴板按原有 CRLF 格式复制；浏览器不允许时选中文本供手动复制。 */
  async function copy(lines: string[], id: string) {
    try {
      await navigator.clipboard.writeText(toClipboardText(lines));
      setStatus(msg(`已复制 ${lines.length} 条。`, `Copied ${lines.length} entries.`));
    } catch {
      const element = document.getElementById(id);
      const selection = window.getSelection();
      if (!element || !selection) {
        setStatus(msg('无法复制，请手动选择结果。', 'Could not copy. Select the result manually.'));
        return;
      }
      const range = document.createRange();
      range.selectNodeContents(element);
      selection.removeAllRanges();
      selection.addRange(range);
      setStatus(msg('已选中结果，请手动复制。', 'Result selected. Copy it using your keyboard.'));
    }
  }

  /** TXT 保留 UTF-8 BOM，下载完成前不撤销浏览器的文件地址。 */
  function download(lines: string[], title: string) {
    const url = URL.createObjectURL(new Blob([toDownloadText(lines)], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = title + '.txt';
    document.body.append(link);
    try {
      link.click();
    } finally {
      link.remove();
      downloads.current.set(url, window.setTimeout(() => {
        URL.revokeObjectURL(url);
        downloads.current.delete(url);
      }, 1000));
    }
  }

  return (
    <Stack component="section" aria-labelledby={titleId} spacing={2}>
      <Box>
        <Typography id={titleId} component="h3" variant="h6">{msg('两列名单查重比对', 'Compare two lists')}</Typography>
        <Typography color="text.secondary">{msg('从 Excel 复制一列，或每行输入一条。内容只在此浏览器处理。', 'Paste a column from Excel or enter one item per line. Your lists stay in this browser.')}</Typography>
      </Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} role="group" aria-label={msg('核对选项', 'Comparison options')}>
        <FormControlLabel control={<Checkbox checked={dedupe} onChange={(_, checked) => { setDedupe(checked); change(); }} />} label={msg('去重，保留第一次出现', 'Deduplicate, keeping the first occurrence')} />
        <FormControlLabel control={<Checkbox checked={ignoreCase} onChange={(_, checked) => { setIgnoreCase(checked); change(); }} />} label={msg('忽略英文字母大小写', 'Ignore ASCII letter case')} />
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
        {[listA, listB].map((value, index) => {
          const side = index === 0 ? 'A' : 'B';
          const summary = summaries[index];
          const helper = summary ? [
            msg(`有效 ${summary.entries.length} 条`, `${summary.entries.length} entries`),
            summary.blankLines > 0 && msg(`忽略 ${summary.blankLines} 个空行`, `${summary.blankLines} blank lines ignored`),
            dedupe && summary.removedDuplicates > 0 && msg(`去重后 ${summary.prepared.length} 条`, `${summary.prepared.length} after deduplication`)
          ].filter(Boolean).join(' · ') : describeError({ ok: false, reason: 'too-large', side });
          return <TextField key={side} fullWidth multiline minRows={9}
            label={msg(`名单 ${side}`, `List ${side}`)} value={value} helperText={helper}
            inputProps={{ spellCheck: false, autoCapitalize: 'off', autoCorrect: 'off', translate: 'no' }}
            onChange={event => { (side === 'A' ? setListA : setListB)(event.target.value); change(); }} />;
        })}
      </Stack>
      <Stack direction="row" gap={1} flexWrap="wrap">
        <Button variant="contained" onClick={() => {
          setOutcome(compareNameLists({ listA, listB, dedupe, ignoreCase }));
          setStale(false);
          setStatus('');
        }}>{msg('开始核对', 'Compare')}</Button>
        <Button variant="outlined" onClick={() => reset(true)}>{msg('填入示例', 'Use example')}</Button>
        <Button onClick={() => reset(false)}>{msg('清空', 'Clear')}</Button>
      </Stack>
      <Typography color="text.secondary" variant="body2">{msg('忽略空行和首尾空格；001 和 1 分开。默认按出现次数配对，结果保留原顺序。', 'Blank lines and surrounding spaces are ignored. 001 and 1 stay distinct. Repeated entries are matched by occurrence, in input order.')}</Typography>
      {outcome && !outcome.ok && <Alert severity="error" ref={node => { outcomeRef.current = node; }} tabIndex={-1}>{describeError(outcome)}</Alert>}
      {result && <Stack spacing={1.5}>
        <Typography component="h4" variant="subtitle1" ref={node => { outcomeRef.current = node; }} tabIndex={-1}>{msg(`核对结果 · 名单 A ${result.countA} 条，名单 B ${result.countB} 条`, `Results · List A: ${result.countA} · List B: ${result.countB}`)}</Typography>
        {stale && <Alert severity="info">{msg('名单或选项已修改，下方仍是上次的核对结果。', 'Inputs changed. These are the previous comparison results.')}</Alert>}
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5}>
          {groups.map(group => {
            const id = `${titleId}-${group.key}`;
            return <Box component="article" key={group.key} sx={{ flex: 1, minWidth: 0, border: 1, borderColor: 'divider', borderRadius: 2, p: 1.5 }}>
              <Typography component="h5" variant="subtitle2">{group.title} · {group.lines.length}</Typography>
              {group.lines.length > 0 ? <Box component="pre" id={id} translate="no" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', overflow: 'auto', maxHeight: 240 }}>{group.lines.join('\n')}</Box> : <Typography color="text.secondary">{msg('没有条目', 'No entries')}</Typography>}
              <Button size="small" disabled={!group.lines.length} aria-label={msg(`复制${group.title}`, `Copy: ${group.title}`)} onClick={() => void copy(group.lines, id)}>{msg('复制', 'Copy')}</Button>
              <Button size="small" disabled={!group.lines.length} aria-label={msg(`下载${group.title}`, `Download: ${group.title}`)} onClick={() => download(group.lines, group.title)}>{msg('下载 TXT', 'Download TXT')}</Button>
            </Box>;
          })}
        </Stack>
      </Stack>}
      <Typography role="status" variant="body2">{status}</Typography>
    </Stack>
  );
}

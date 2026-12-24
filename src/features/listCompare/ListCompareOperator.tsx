import {
  Alert, Box, Button, Checkbox, FormControlLabel, Stack, TextField, Typography
} from '@mui/material';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { makeReport, reportBlob } from './report';
import TraceTable from './TraceTable';
import {
  LIST_COMPARE_MAX_CHARS, SAMPLE_LIST_A, SAMPLE_LIST_B, compareNameLists,
  explainCompareFailure, summarizeList, toClipboardText, toDownloadText,
  type CompareFailure, type CompareResult
} from './compare';

/** 工作台只传两个开关，空白、重复或额外参数不能部分生效，更不能注入名单文本。 */
function initialRules() {
  const hash = window.location.hash;
  const manual = { desk: false, invalid: false, dedupe: false, ignoreCase: false };
  if (!hash.startsWith('#desk-list-')) return manual;
  const match = /^#desk-list-v1\?dedupe=([01])&ignoreCase=([01])$/.exec(hash);
  if (!match) return { ...manual, invalid: true };
  return { desk: true, invalid: false, dedupe: match[1] === '1', ignoreCase: match[2] === '1' };
}

/** Excel 工作区的两列比对面板：仅在浏览器处理；修改输入后保留并标记上次结果。 */
export default function ListCompareOperator() {
  const { i18n } = useTranslation('translation');
  const zh = (i18n.resolvedLanguage ?? i18n.language ?? 'zh').startsWith('zh');
  const msg = (cn: string, en: string) => zh ? cn : en;
  const titleId = useId();
  const [listA, setListA] = useState('');
  const [listB, setListB] = useState('');
  const [preset] = useState(initialRules);
  const [dedupe, setDedupe] = useState(preset.dedupe);
  const [ignoreCase, setIgnoreCase] = useState(preset.ignoreCase);
  const [tab, setTab] = useState(0);
  const [saving, setSaving] = useState(false);
  const revision = useRef(0);
  const panel = useRef<HTMLElement>(null);
  const [outcome, setOutcome] = useState<CompareResult | null>(null);
  const [stale, setStale] = useState(false);
  const [status, setStatus] = useState('');
  const outcomeRef = useRef<HTMLElement | null>(null);
  const downloads = useRef(new Map<string, number>());
  useEffect(() => {
    // 仅从工作台深链进入时定位到核对区域，原教程和其他操作入口不改变滚动位置。
    if (preset.desk || preset.invalid) panel.current?.scrollIntoView({ block: 'start' });
  }, [preset]);
  useEffect(() => {
    const urls = downloads.current;
    return () => {
      revision.current++;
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
    revision.current++;
    setStale(true);
    setStatus('');
  };
  const reset = (example: boolean) => {
    revision.current++;
    setStale(false);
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
  const report = useMemo(() => result ? makeReport(result, zh) : null, [result, zh]);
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

  /** TXT 和完整报告共用下载、释放流程，切换页面时清理未到期的文件地址。 */
  function download(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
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

  /** 首次加载 Excel 导出模块期间如已改动名单、规则或重新核对，不再下载上一版。 */
  async function downloadReport() {
    if (!report || stale || saving) return;
    const current = revision.current;
    setSaving(true);
    setStatus('');
    try {
      const blob = await reportBlob(report);
      if (current === revision.current) {
        download(blob, msg('名单核对', 'list-comparison') + (report.long ? '.json' : '.xlsx'));
      }
    } catch {
      if (current === revision.current) setStatus(msg('报告生成失败，请重试或分段核对。', 'Could not export. Retry or compare smaller batches.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Stack component="section" ref={panel} aria-labelledby={titleId} spacing={2} sx={{ minWidth: 0, scrollMarginTop: 80 }}>
      <Box>
        <Typography id={titleId} component="h3" variant="h6">{msg('两列名单查重比对', 'Compare two lists')}</Typography>
        <Typography color="text.secondary">{msg('从 Excel 复制一列，或每行输入一条。内容只在此浏览器处理。', 'Paste a column from Excel or enter one item per line. Your lists stay in this browser.')}</Typography>
      </Box>
      {preset.invalid && <Alert severity="warning">{msg('工作台选项无效，请手动核对规则。', 'Invalid Desk options. Check the rules manually.')}</Alert>}
      {preset.desk && <Typography color="primary" variant="body2">{msg('已带入工作台的匹配规则，请分别粘贴两份名单。', 'Desk options applied. Paste both lists below.')}</Typography>}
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
          return <TextField key={side} fullWidth multiline minRows={6} maxRows={14}
            label={msg(`名单 ${side}`, `List ${side}`)} value={value} helperText={helper}
            inputProps={{ spellCheck: false, autoCapitalize: 'off', autoCorrect: 'off', translate: 'no' }}
            onChange={event => { (side === 'A' ? setListA : setListB)(event.target.value); change(); }} />;
        })}
      </Stack>
      <Stack direction="row" gap={1} flexWrap="wrap">
        <Button variant="contained" onClick={() => {
          revision.current++;
          setTab(0);
          setOutcome(compareNameLists({ listA, listB, dedupe, ignoreCase }));
          setStale(false);
          setStatus('');
        }}>{msg('开始核对', 'Compare')}</Button>
        <Button variant="outlined" onClick={() => reset(true)}>{msg('填入示例', 'Use example')}</Button>
        <Button onClick={() => reset(false)}>{msg('清空', 'Clear')}</Button>
      </Stack>
      <Typography color="text.secondary" variant="body2">{msg('每行按文字核对，忽略空行和首尾空格，001 和 1 分开。默认按出现次数配对；有同名人员时请改用工号等唯一编号。', 'Blank lines and surrounding spaces are ignored. 001 and 1 stay distinct. Repeated entries pair by occurrence. Use unique IDs to distinguish people with the same name.')}</Typography>
      {outcome && !outcome.ok && <Alert severity="error" ref={node => { outcomeRef.current = node; }} tabIndex={-1}>{describeError(outcome)}</Alert>}
      {result && report && <Stack spacing={1.5} sx={{ minWidth: 0 }}>
        <Typography component="h4" variant="subtitle1" ref={node => { outcomeRef.current = node; }} tabIndex={-1}>{msg(`核对结果 · 名单 A ${result.countA} 条，名单 B ${result.countB} 条`, `Results · List A: ${result.countA} · List B: ${result.countB}`)}</Typography>
        {stale && <Alert severity="info">{msg('名单或选项已修改，下方仍是上次的核对结果。重新核对后可复制和下载。', 'Inputs changed. These are the previous comparison results.')}</Alert>}
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5}>
          {groups.map(group => {
            const id = `${titleId}-${group.key}`;
            return <Box component="article" key={group.key} sx={{ flex: 1, minWidth: 0, border: 1, borderColor: 'divider', borderRadius: 2, p: 1.5 }}>
              <Typography component="h5" variant="subtitle2">{group.title} · {group.lines.length}</Typography>
              {group.lines.length > 0 ? <Box component="pre" id={id} translate="no" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', overflow: 'auto', maxHeight: 240 }}>{group.lines.join('\n')}</Box> : <Typography color="text.secondary">{msg('没有条目', 'No entries')}</Typography>}
              <Button size="small" disabled={stale || !group.lines.length} aria-label={msg(`复制${group.title}`, `Copy: ${group.title}`)} onClick={() => void copy(group.lines, id)}>{msg('复制', 'Copy')}</Button>
              <Button size="small" disabled={stale || !group.lines.length} aria-label={msg(`下载${group.title}`, `Download: ${group.title}`)} onClick={() => download(new Blob([toDownloadText(group.lines)], { type: 'text/plain;charset=utf-8' }), group.title + '.txt')}>{msg('下载 TXT', 'Download TXT')}</Button>
            </Box>;
          })}
        </Stack>
        <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
          {[0, 1].map(index => (
            <Button size="small" key={index} aria-pressed={tab === index}
              variant={tab === index ? 'contained' : 'outlined'} onClick={() => setTab(index)}>
              {report.tables[index].name}
              {index === 1 && msg(' · ' + result.trace.duplicates.length + ' 组', ' · ' + result.trace.duplicates.length + ' groups')}
            </Button>
          ))}
          <Button variant="outlined" size="small" disabled={stale || saving} onClick={() => void downloadReport()}>
            {msg('下载完整报告', 'Download full report')} · {report.long ? 'JSON' : 'Excel'}
          </Button>
        </Stack>
        <Typography variant="body2" color="text.secondary">
          {tab === 1 ? msg('各侧分别查重，包含首次出现。重复明细不额外计入交集和差集。', 'Duplicates are per list and include the first occurrence. They do not add to the comparison totals.')
            : msg('行号从各自粘贴内容的第一行算起，保留空行位置和原始写法。', 'Rows start at 1 in each pasted list, including blank lines. Original spelling is preserved.')}
        </Typography>
        {report.long && <Typography variant="body2">{msg('原文超过 Excel 单元格长度限制，完整报告改用 JSON 避免截断。', 'Long entries exceed the Excel cell limit. Download JSON to keep them intact.')}</Typography>}
        <TraceTable key={revision.current + ':' + tab} table={report.tables[tab]} zh={zh} />
      </Stack>}
      <Typography role="status" variant="body2">{status}</Typography>
    </Stack>
  );
}

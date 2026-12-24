import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, Paper, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { ToolComponentProps } from '@tools/defineTool';
import { limits } from '../../../../features/documents/source';
import type { Message } from './compare.worker';
import { scope, type Batch } from './report';
import Differences from './Differences';
import cmapLicense from 'pdfjs-dist/cmaps/LICENSE?raw';
import foxitLicense from 'pdfjs-dist/standard_fonts/LICENSE_FOXIT?raw';
import liberationLicense from 'pdfjs-dist/standard_fonts/LICENSE_LIBERATION?raw';

const formats = ['.pdf', '.docx', '.txt', '.md'];

/** 按导入顺序逐版核对，允许重设基准。所有读取和差异计算均在本机后台线程内完成。 */
export default function DocumentCompare({ title }: ToolComponentProps) {
  const { i18n } = useTranslation();
  const zh = (i18n.resolvedLanguage ?? i18n.language).startsWith('zh');
  const msg = (cn: string, en: string) => zh ? cn : en;
  const [files, setFiles] = useState<File[]>([]);
  const [normalize, setNormalize] = useState(false);
  const [batch, setBatch] = useState<Batch>();
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const worker = useRef<Worker>();
  const timer = useRef<number>();
  const result = useRef<HTMLDivElement>(null);
  const errors = {
    type: msg('请选择 PDF、DOCX、UTF-8 的 TXT 或 Markdown。', 'Choose PDF, DOCX, UTF-8 TXT or Markdown.'),
    size: msg('单个文件不能超过 20 MB。', 'The per-file limit is 20 MB.'),
    large: msg('文件超过读取范围，请拆分后再比对。', 'This document exceeds the limits. Split it before comparing.'),
    protected: msg('文件受保护或不允许复制，请改用已获授权的可读副本。', 'Protected or restricted. Choose an authorized, readable copy.'),
    invalid: msg('无法读取正文，请检查格式、编码和文件是否完整。', 'Check the format, encoding and file integrity.'),
    font: msg('PDF 字体或字符映射未能读取，未生成比对结果。请检查静态资源或换用有文字层的副本。', 'Unable to load PDF font or character mapping data. Check static assets or choose a searchable copy.'),
    noText: msg('未读到正文。扫描件请先识别文字，不能据此判断没有变化。', 'No text found. Run OCR on scanned documents before comparing.'),
    complex: msg('差异过多，无法可靠完成整份比对，请分段处理。', 'Too many differences. Compare smaller sections.')
  };

  /** 取消和换件立即结束旧线程，连同预览及旧下载一起失效。 */
  function stop() {
    window.clearTimeout(timer.current);
    worker.current?.terminate();
    worker.current = undefined;
  }
  useEffect(() => stop, []);
  useEffect(() => { if (batch) result.current?.focus(); }, [batch]);

  function reset(message = '') {
    stop();
    setProgress('');
    setBatch(undefined);
    setError(message);
  }

  function replace(next: File[]) {
    reset();
    setFiles(next);
  }

  /** 不跳过不支持的文件，不截取前六个冒充成功。 */
  function add(list: File[]) {
    if (!list.length) return;
    const next = [...files, ...list];
    if (next.length > 6 || next.reduce((sum, file) => sum + file.size, 0) > 60 * 1024 * 1024) {
      return reset(msg('本次未添加。最多 6 个文件，合计 60 MB，请分批处理。', 'Nothing added. Select up to 6 files and 60 MB in total.'));
    }
    for (const file of list) {
      if (!formats.some(ext => file.name.toLowerCase().endsWith(ext))) return reset(file.name + ' · ' + errors.type);
      if (file.size > limits.bytes) return reset(file.name + ' · ' + errors.size);
    }
    replace(next);
  }

  /** 一次只处理一批；消息绑定到发起它的线程，不把过期进度或成品显示到新批次。 */
  function run() {
    if (worker.current || files.length < 2) return;
    reset();
    const failed = msg('未能完成比对，请检查文件或分段重试。', 'Could not complete comparison. Check your files or compare smaller sections.');
    setProgress(msg('正在准备…', 'Preparing…'));
    try {
      const active = new Worker(new URL('./compare.worker.ts', import.meta.url), { type: 'module' });
      worker.current = active;
      active.onmessage = ({ data }: MessageEvent<Message>) => {
        if (worker.current !== active) return;
        if (data.type === 'progress') {
          const part = data.stage === 'read' ? msg('读取', 'Reading') : msg('比对', 'Comparing');
          const page = data.page ? ' · ' + data.page + '/' + data.pages + msg(' 页', ' pages') : '';
          setProgress(part + ' ' + (data.index + 1) + '/' + files.length + page);
        } else if (data.type === 'error') {
          reset((data.index + 1) + '. ' + files[data.index].name + ' · ' + errors[data.issue]);
        } else {
          stop();
          setProgress('');
          setBatch({ docs: data.docs, results: data.results, normalize });
        }
      };
      active.onerror = active.onmessageerror = () => { if (worker.current === active) reset(failed); };
      timer.current = window.setTimeout(() => reset(msg('已等待 2 分钟，任务已停止。请拆分后重试。', 'Stopped after 2 minutes. Split the files and retry.')), 120000);
      active.postMessage({ files, normalize });
    } catch {
      reset(failed);
    }
  }

  return (
    <Stack id="tool" aria-label={title} spacing={2} sx={{ width: '100%', maxWidth: 1100, mx: 'auto' }}>
      <Paper variant="outlined" sx={{ p: { xs: 1.75, sm: 2.5 }, minWidth: 0 }}
        onDragOver={event => event.preventDefault()}
        onDrop={event => { event.preventDefault(); add(Array.from(event.dataTransfer.files)); }}>
        <Stack spacing={1.5}>
          <Typography component="h2" variant="h6">{msg('选择基准和对照版本', 'Select a reference and versions')}</Typography>
          <Typography variant="body2" color="text.secondary">
            {msg('拖入或选择 2–6 份 PDF、DOCX、TXT 或 Markdown。第一份为基准，可更换。单份 20 MB，合计 60 MB。',
              'Drop or select 2–6 PDF, DOCX, TXT or Markdown files. The first is the reference. Limit: 20 MB each, 60 MB total.')}
          </Typography>
          <input ref={input} type="file" hidden multiple accept={formats.join(',')}
            onChange={event => { add(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
          {files.map((file, index) => (
            <Stack key={index} direction="row" gap={1} alignItems="center" flexWrap="wrap"
              sx={{ borderBottom: 1, borderColor: 'divider', pb: 1 }}>
              <Typography fontWeight={index === 0 ? 600 : 400}
                sx={{ flex: '1 1 160px', overflowWrap: 'anywhere' }}>{index + 1}. {file.name}</Typography>
              <Typography variant="body2" color="text.secondary">{(file.size / 1024).toFixed(1)} KiB</Typography>
              {index === 0 ? <Typography color="primary">{msg('基准', 'Reference')}</Typography> :
                <Button size="small" aria-label={msg('设为基准 ', 'Use as reference ') + (index + 1)}
                  onClick={() => replace([file, ...files.filter((_, i) => i !== index)])}>{msg('设为基准', 'Use as reference')}</Button>}
              <Button size="small" aria-label={msg('移除 ', 'Remove ') + (index + 1)}
                onClick={() => replace(files.filter((_, i) => i !== index))}>{msg('移除', 'Remove')}</Button>
            </Stack>
          ))}
          <Stack direction="row" gap={1} flexWrap="wrap">
            <Button variant="outlined" disabled={files.length >= 6} onClick={() => input.current?.click()}>
              {files.length ? msg('添加版本', 'Add files') : msg('选择文档', 'Select documents')}
            </Button>
            {!!files.length && <Button onClick={() => replace([])}>{msg('清空', 'Clear')}</Button>}
          </Stack>
          <FormControlLabel label={msg('忽略首尾和连续空白差异', 'Normalize surrounding and repeated whitespace')}
            control={<Checkbox checked={normalize} onChange={(_, value) => { reset(); setNormalize(value); }} />} />
          <Typography variant="body2" color="text.secondary">{scope(zh, normalize)}</Typography>
          <Typography variant="caption" color="text.secondary">
            {msg('单份最多 500 页 PDF、2 万个文字单元或 100 万字符；DOCX 正文 XML 最多 12 MB。文本使用 UTF-8。',
              'Per file: 500 PDF pages, 20,000 text units or 1 million characters; DOCX body XML up to 12 MB. Use UTF-8 text.')}
          </Typography>
          {progress ? (
            <Stack direction="row" alignItems="center" spacing={1}>
              <Typography role="status">{progress}</Typography>
              <Button onClick={() => reset(msg('已取消，未保留部分结果。', 'Cancelled. No partial results kept.'))}>
                {msg('取消', 'Cancel')}
              </Button>
            </Stack>
          ) : (
            <Button variant="contained" sx={{ alignSelf: 'flex-start' }} disabled={files.length < 2 || !!batch}
              onClick={run}>{msg('开始比对', 'Compare documents')}</Button>
          )}
          {error && <Alert severity="warning" sx={{ overflowWrap: 'anywhere' }}>{error}</Alert>}
        </Stack>
      </Paper>
      {batch && <Box ref={result} tabIndex={-1} sx={{ minWidth: 0 }}><Differences batch={batch} zh={zh} /></Box>}
      <Box component="details" sx={{ color: 'text.secondary', fontSize: 13 }}>
        <summary style={{ cursor: 'pointer' }}>{msg('PDF 字体和字符映射许可', 'PDF font and character mapping licenses')}</summary>
        <Box component="pre" sx={{ maxHeight: 240, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {[cmapLicense, foxitLicense, liberationLicense].join('\n\n')}
        </Box>
      </Box>
    </Stack>
  );
}

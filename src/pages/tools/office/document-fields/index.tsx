import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, Paper, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { ToolComponentProps } from '@tools/defineTool';
import { limits } from '../../../../features/documents/source';
import DocumentLicenses from '../../../../features/documents/DocumentLicenses';
import type { Message } from './extract.worker';
import { agreement, invoice, parseFields, readPreset, type Extraction } from './fields';
import Review from './Review';

const formats = ['.pdf', '.docx', '.txt', '.md'];

/** 模板、原件及人工核对结果仅保存在本次页面内。改变来源或提取规则后须重新核对。 */
export default function DocumentFields({ title }: ToolComponentProps) {
  const { i18n } = useTranslation();
  const zh = (i18n.resolvedLanguage ?? i18n.language).startsWith('zh');
  const msg = (cn: string, en: string) => zh ? cn : en;
  const [preset] = useState(() => readPreset(window.location.hash));
  const [input, setInput] = useState(preset.desk || preset.invalid ? preset.rules : zh ? invoice : 'Invoice number|Invoice no.\nInvoice date\nTotal');
  const [files, setFiles] = useState<File[]>([]);
  const [perPage, setPerPage] = useState(false);
  const [result, setResult] = useState<Extraction>();
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const worker = useRef<Worker>();
  const timer = useRef<number>();
  const picker = useRef<HTMLInputElement>(null);
  const output = useRef<HTMLDivElement>(null);
  const fields = parseFields(input);
  const errors = {
    type: msg('请选择 PDF、DOCX、UTF-8 的 TXT 或 Markdown。', 'Choose PDF, DOCX, UTF-8 TXT or Markdown.'),
    size: msg('单个文件超过 20 MB。', 'The per-file limit is 20 MB.'),
    large: msg('正文超过读取范围，请拆分后处理。', 'The document is too large. Split it and retry.'),
    protected: msg('受保护的文件，请改用有权限的可读副本。', 'Use an authorized readable copy of this protected file.'),
    font: msg('缺少 PDF 字体或字符映射，请检查资源或更换副本。', 'Missing PDF font or character mapping. Check assets or replace the file.'),
    noText: msg('未读到正文。扫描件需要先识别文字。', 'No readable text. Scanned pages require OCR.'),
    invalid: msg('无法读取正文，请检查文件和编码。', 'Check the document format and encoding.'),
    fieldLimit: msg('候选超过 1 万个或单值超过 32767 字符，请减少字段或拆分文件。', 'Over 10,000 candidates or 32,767 characters in one value. Reduce fields or split the file.')
  };

  function stop() {
    window.clearTimeout(timer.current);
    worker.current?.terminate();
    worker.current = undefined;
  }
  useEffect(() => stop, []);
  useEffect(() => { if (result) output.current?.focus(); }, [result]);

  /** 按输入事件即时清除旧值，运行中的工作线程不复用。 */
  function reset(message = '') {
    stop();
    setProgress('');
    setError(message);
    setResult(undefined);
  }

  /** 整组选件通过检查才追加；同名文件靠序号区分，不擅自合并。 */
  function add(incoming: File[]) {
    if (!incoming.length) return;
    const next = [...files, ...incoming];
    if (next.length > 6 || next.reduce((sum, file) => sum + file.size, 0) > 60 * 1024 * 1024) {
      return reset(msg('本次未添加。最多 6 份、合计 60 MB，请分批处理。', 'Nothing added. Choose up to 6 files and 60 MB total.'));
    }
    for (const file of incoming) {
      if (!formats.some(ext => file.name.toLowerCase().endsWith(ext))) return reset(file.name + ' · ' + errors.type);
      if (file.size > limits.bytes) return reset(file.name + ' · ' + errors.size);
    }
    reset();
    setFiles(next);
  }

  function update(text: string) {
    reset();
    setInput(text);
  }

  /** 只处理确认的本机快照，超时、错误与主动取消都不返回半批数据。 */
  function run() {
    if (!files.length || !fields || worker.current) return;
    reset();
    const failed = msg('提取失败，请检查输入并重试。', 'Could not extract. Check your input.');
    try {
      const active = new Worker(new URL('./extract.worker.ts', import.meta.url), { type: 'module' });
      worker.current = active;
      setProgress(msg('正在准备…', 'Preparing…'));
      active.onmessage = ({ data }: MessageEvent<Message>) => {
        if (worker.current !== active) return;
        if (data.type === 'progress') {
          const pages = data.page ? ' · ' + data.page + '/' + data.pages + msg(' 页', ' pages') : '';
          setProgress(msg('读取 ', 'Reading ') + (data.index + 1) + '/' + files.length + pages);
        } else if (data.type === 'error') {
          reset((data.index + 1) + '. ' + files[data.index].name + ' · ' + errors[data.issue]);
        } else {
          stop();
          setProgress('');
          setResult(data.batch);
        }
      };
      active.onerror = active.onmessageerror = () => { if (active === worker.current) reset(failed); };
      timer.current = window.setTimeout(() => reset(msg('处理超过 2 分钟，已停止。请分批重试。', 'Stopped after 2 minutes. Use smaller batches.')), 120000);
      active.postMessage({ files, fields, perPage });
    } catch {
      reset(failed);
    }
  }

  return (
    <Stack id="tool" spacing={2.5} aria-label={title} sx={{ width: '100%', maxWidth: 1100, mx: 'auto' }}>
      {preset.invalid && <Alert severity="warning">{msg('工作台字段无效，请手动设定。', 'Invalid Desk preset. Select fields manually.')}</Alert>}
      {preset.desk && <Typography color="primary">
        {preset.rules ? msg('已带入字段，请核对标签。', 'Check the labels from Desk.') : msg('请按原件中的标签填写自定义字段。', 'Enter custom labels as written in your documents.')}
      </Typography>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 2 }}>
        <Paper variant="outlined" sx={{ p: 2.5, minWidth: 0 }}
          onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); add(Array.from(event.dataTransfer.files)); }}>
          <Stack spacing={1.5}>
            <Typography component="h2" variant="h6">{msg('来源文件', 'Source documents')}</Typography>
            <Typography variant="body2">{msg('选择或拖入 1–6 份 PDF、DOCX、TXT 或 Markdown。单份 20 MB，合计 60 MB。',
              'Choose or drop 1–6 PDF, DOCX, TXT or Markdown files. 20 MB each, 60 MB total.')}</Typography>
            <input hidden multiple type="file" accept={formats.join(',')} ref={picker}
              onChange={event => { add(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
            {files.map((file, i) => (
              <Stack key={i} direction="row" alignItems="center" gap={1}>
                <Typography sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{i + 1}. {file.name}</Typography>
                <Button size="small" aria-label={msg('移除 ', 'Remove ') + (i + 1)}
                  onClick={() => { reset(); setFiles(files.filter((_, j) => i !== j)); }}>{msg('移除', 'Remove')}</Button>
              </Stack>
            ))}
            <Stack direction="row" gap={1}>
              <Button variant="outlined" disabled={files.length >= 6} onClick={() => picker.current?.click()}>
                {files.length ? msg('继续添加', 'Add more') : msg('选择文档', 'Choose files')}
              </Button>
              {!!files.length && <Button onClick={() => { reset(); setFiles([]); }}>{msg('清空文件', 'Clear files')}</Button>}
            </Stack>
            <FormControlLabel control={<Checkbox checked={perPage} onChange={(_, on) => { reset(); setPerPage(on); }} />}
              label={msg('PDF 每页单独一行', 'One row per PDF page')} />
            <Typography variant="body2" color="text.secondary">
              {msg('只找正文中的文字标签，不识别扫描图片或印章。单份最多 500 页 PDF、2 万文字单元、100 万字符；DOCX 正文 XML 最多 12 MB。文本使用 UTF-8。',
                'Body text labels only, no image or stamp recognition. Per file: 500 PDF pages, 20,000 blocks, 1 million characters, 12 MB of DOCX body XML. Use UTF-8 text.')}
            </Typography>
          </Stack>
        </Paper>
        <Paper variant="outlined" sx={{ p: 2.5, minWidth: 0 }}>
          <Stack spacing={1.5}>
            <Typography component="h2" variant="h6">{msg('要提取的列', 'Fields to extract')}</Typography>
            <Stack direction="row" gap={1} flexWrap="wrap">
              <Button size="small" variant="outlined" onClick={() => update(zh ? invoice : 'Invoice number|Invoice no.\nInvoice date\nTotal')}>
                {msg('发票', 'Invoice')}
              </Button>
              <Button size="small" variant="outlined" onClick={() => update(zh ? agreement : 'Contract number\nParty A\nParty B\nContract amount\nSignature date')}>
                {msg('合同', 'Contract')}
              </Button>
              <Button size="small" onClick={() => update('')}>{msg('自定义', 'Custom')}</Button>
            </Stack>
            <TextField label={msg('字段与别名', 'Labels and aliases')} multiline minRows={4} maxRows={10}
              value={input} onChange={event => update(event.target.value)} error={!!input && !fields}
              helperText={fields || !input
                ? msg('每行一列，用 | 分隔同义标签，首项为列名。按原文字面匹配，例如「合同编号|合同号」。', 'One column per line. Separate equivalent labels with |. The first is the column name.')
                : msg('最多 12 列，每列最多 8 个标签，每个 1–40 字符。标签不能重复或含冒号、等号、分号、制表符。', 'Up to 12 columns, 8 labels per column, 1–40 characters each. Use unique labels without colons, equals signs, semicolons or tabs.')} />
            {progress ? <Stack direction="row" alignItems="center" spacing={1}>
              <Typography role="status">{progress}</Typography>
              <Button onClick={() => reset(msg('已取消，未保留部分结果。','Cancelled. No partial results kept.'))}>{msg('取消', 'Cancel')}</Button>
            </Stack> : <Button variant="contained" disabled={!fields || !files.length || !!result} onClick={run}>
              {msg('提取并核对', 'Extract and review')}
            </Button>}
          </Stack>
        </Paper>
      </Box>
      {error && <Alert severity="warning" sx={{ overflowWrap: 'anywhere' }}>{error}</Alert>}
      {result && <Box ref={output} tabIndex={-1} sx={{ minWidth: 0 }}><Review batch={result} zh={zh} /></Box>}
      <DocumentLicenses zh={zh} />
    </Stack>
  );
}

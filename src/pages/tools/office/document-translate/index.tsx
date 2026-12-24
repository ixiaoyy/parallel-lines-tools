import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Paper, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { ToolComponentProps } from '@tools/defineTool';
import type { DocumentText } from '../../../../features/documents/source';
import DocumentLicenses from '../../../../features/documents/DocumentLicenses';
import { languages, type Language } from './model';
import type { Message } from './read.worker';
import TranslationEditor from './TranslationEditor';

export default function DocumentTranslate({ title }: ToolComponentProps) {
  const { i18n } = useTranslation();
  const zh = (i18n.resolvedLanguage ?? i18n.language).startsWith('zh');
  const msg = (cn: string, en: string) => zh ? cn : en;
  const targetCode = /^#desk-translation-v1\?target=([a-z]{2})$/.exec(window.location.hash)?.[1];
  const target = targetCode && Object.hasOwn(languages, targetCode) ? targetCode as Language : zh ? 'en' : 'zh';
  const [doc, setDoc] = useState<DocumentText>();
  const [fileName, setName] = useState('');
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const active = useRef<Worker>();
  const timer = useRef<number>();
  const picker = useRef<HTMLInputElement>(null);
  const errors = {
    type: msg('请选择 PDF、DOCX、TXT 或 Markdown。', 'Choose PDF, DOCX, TXT or Markdown.'),
    size: msg('文件超过 20 MiB。请拆分后再试。', 'The file exceeds 20 MiB. Split it and retry.'),
    large: msg('超过正文读取上限，请拆分后处理。', 'The document exceeds the reading limits. Split it and retry.'),
    protected: msg('文档受保护，请使用有权读取的副本。', 'Use an authorized readable copy of this document.'),
    font: msg('无法读取 PDF 字符映射，请检查资源或更换原件。', 'PDF character mappings could not be loaded.'),
    invalid: msg('无法读取正文，请检查文档格式或编码。', 'Could not read the body. Check the format and encoding.'),
    noText: msg('没有可读正文，扫描件需要先识别文字。', 'No readable text. Scans need OCR first.')
  };

  /** 换原件或关闭页面立即终止读取，旧草稿和选中的请求范围一起撤下。 */
  function stop() {
    window.clearTimeout(timer.current);
    active.current?.terminate();
    active.current = undefined;
  }
  useEffect(() => stop, []);

  function read(file: File) {
    stop();
    setDoc(undefined);
    setError('');
    setName(file.name);
    setProgress(msg('正在读取正文…', 'Reading body…'));
    const fail = (text: string) => { stop(); setProgress(''); setError(text); };
    try {
      const worker = new Worker(new URL('./read.worker.ts', import.meta.url), { type: 'module' });
      active.current = worker;
      worker.onmessage = ({ data }: MessageEvent<Message>) => {
        if (worker !== active.current) return;
        if ('doc' in data) { stop(); setProgress(''); setDoc(data.doc); }
        else if ('issue' in data) fail(errors[data.issue]);
        else setProgress(msg('读取页码 ', 'Reading page ') + data.page + ' / ' + data.total);
      };
      worker.onerror = worker.onmessageerror = () => { if (active.current === worker) fail(errors.invalid); };
      timer.current = window.setTimeout(() => fail(msg('读取超时，请拆分重试。', 'Reading timed out. Split the source and retry.')), 120000);
      worker.postMessage(file);
    } catch { fail(errors.invalid); }
  }

  return (
    <Stack id="tool" aria-label={title} spacing={2} sx={{ width: '100%', maxWidth: 980, mx: 'auto', minWidth: 0 }}>
      <Paper variant="outlined" sx={{ p: { xs: 1.75, md: 2.5 } }}>
        <Stack spacing={1.5}>
          <Typography component="h2" variant="h6">{msg('打开待译文档', 'Open a source document')}</Typography>
          <Typography variant="body2" color="text.secondary">
            {msg('支持带文字层的 PDF、DOCX、UTF-8 TXT 或 Markdown。单份 20 MiB、500 页 PDF、2 万文字单元、100 万正文字符；DOCX 正文 XML 限 12 MiB。图片、印章不在翻译范围内。',
              'Searchable PDF, DOCX, UTF-8 text or Markdown. Limit: 20 MiB, 500 PDF pages, 20,000 text blocks, 1 million body characters, or 12 MiB of DOCX body XML. Images and stamps are excluded.')}
          </Typography>
          {fileName && <Typography sx={{ overflowWrap: 'anywhere' }}>{fileName}</Typography>}
          <input ref={picker} type="file" hidden accept=".pdf,.docx,.txt,.md" onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) read(file);
          }} />
          <Stack direction="row" gap={1} flexWrap="wrap">
            <Button variant="outlined" onClick={() => picker.current?.click()}>
              {fileName ? msg('换文档（清空旧草稿）', 'Replace source and clear drafts') : msg('选择文档', 'Choose document')}
            </Button>
            {progress && <Button onClick={() => { stop(); setProgress(''); setError(msg('读取已取消。', 'Reading cancelled.')); }}>
              {msg('取消读取', 'Cancel reading')}
            </Button>}
          </Stack>
          {progress && <Typography role="status">{progress}</Typography>}
          {error && <Alert severity="warning">{error}</Alert>}
        </Stack>
      </Paper>
      {doc && <TranslationEditor doc={doc} target={target} zh={zh} />}
      <DocumentLicenses zh={zh} />
    </Stack>
  );
}

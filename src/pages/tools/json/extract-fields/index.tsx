import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Paper, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { ToolComponentProps } from '@tools/defineTool';
import type { Request, Result } from './extract.worker';
import { initialPreset, limits, modes, orderKeys, parseRules, sample, type Mode } from './rules';
import type { ExtractionRow, Problem } from './service';
import Results from './Results';

type ErrorKey = Problem | 'failed' | 'fileError' | 'cancelled' | 'timeout';

/** 原文、规则和本次快照分开保存。预览只用示例，不会把用户内容自动提交给提取器。 */
export default function ExtractFields({ title }: ToolComponentProps) {
  const { t, i18n } = useTranslation('json', { keyPrefix: 'extractFields' });
  const [preset] = useState(() => initialPreset(window.location.hash));
  const [mode, setMode] = useState<Mode>(preset.mode);
  const [fields, setFields] = useState(preset.desk || preset.invalid ? preset.fields :
    i18n.language.startsWith('zh') ? '订单号' : 'orderId');
  const [source, setSource] = useState('');
  const [rows, setRows] = useState<ExtractionRow[]>([]);
  const [error, setError] = useState<ErrorKey>();
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const active = useRef<Worker>();
  const timer = useRef<number>();
  const revision = useRef(0);
  const output = useRef<HTMLDivElement>(null);
  const rules = parseRules(fields, mode);
  const example = rules ? sample(rules[0], mode) : '';

  /** 改动、取消或卸载都使之前的读取无效，并真正终止解析线程。 */
  function stop() {
    revision.current++;
    window.clearTimeout(timer.current);
    active.current?.terminate();
    active.current = undefined;
  }
  useEffect(() => stop, []);
  useEffect(() => {
    if (rows.length) output.current?.focus();
  }, [rows]);

  /** 结果必须和当前输入一致，失败时既不保留旧下载也不改写原文。 */
  function reset(reason?: ErrorKey) {
    stop();
    setBusy(false);
    setRows([]);
    setError(reason);
  }

  /** 只在原文框为空时导入本机 UTF-8 文本。读取期间输入发生变化则忽略迟到结果。 */
  async function readFile(input: File) {
    reset();
    if (input.size > 4 * 1024 * 1024) return setError('tooLarge');
    const id = revision.current;
    setBusy(true);
    timer.current = window.setTimeout(() => reset('timeout'), 30000);
    try {
      const content = new TextDecoder('utf-8', { fatal: true }).decode(await input.arrayBuffer());
      if (id !== revision.current) return;
      reset();
      if (content.length > limits.characters) setError('tooLarge');
      else if (content.includes('\0')) setError('fileError');
      else setSource(content);
    } catch {
      if (id === revision.current) reset('fileError');
    }
  }

  /** 明确点击后才开始；每次最多处理一份快照，超时不重试。 */
  function run() {
    if (!rules || active.current || busy) return;
    reset();
    if (source.length > limits.characters) return setError('tooLarge');
    setBusy(true);
    try {
      const worker = new Worker(new URL('./extract.worker.ts', import.meta.url), { type: 'module' });
      active.current = worker;
      worker.onmessage = ({ data }: MessageEvent<Result>) => {
        if (worker !== active.current) return;
        if ('error' in data) reset(data.error);
        else {
          stop();
          setBusy(false);
          setRows(data.rows);
        }
      };
      worker.onerror = worker.onmessageerror = () => {
        if (worker === active.current) reset('failed');
      };
      timer.current = window.setTimeout(() => reset('timeout'), 30000);
      worker.postMessage({ source, mode, fields } satisfies Request);
    } catch {
      reset('failed');
    }
  }

  return (
    <Stack id="tool" aria-label={title} spacing={2.5} sx={{ minWidth: 0 }}>
      {preset.invalid && <Alert severity="warning">{t('badPreset')}</Alert>}
      {preset.desk && <Typography color="primary">{t('desk')}</Typography>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 3fr) minmax(0, 2fr)' }, gap: 2.5 }}>
        <Stack spacing={1.5} sx={{ minWidth: 0 }}>
          <TextField label={t('source')} fullWidth multiline minRows={10} maxRows={20}
            value={source} placeholder={t('paste')} InputLabelProps={{ shrink: true }}
            inputProps={{ spellCheck: false, translate: 'no', autoCorrect: 'off', autoCapitalize: 'off' }}
            onChange={event => { reset(); setSource(event.target.value); }} />
          <Stack direction="row" gap={1} flexWrap="wrap">
            <input type="file" hidden accept=".txt,.json,.jsonl,.ndjson" ref={file} onChange={event => {
              const input = event.target.files?.[0];
              event.target.value = '';
              if (input) void readFile(input);
            }} />
            <Button variant="outlined" disabled={busy || !!source} onClick={() => file.current?.click()}>{t('choose')}</Button>
            <Button disabled={busy || !!source || !example} onClick={() => { reset(); setSource(example); }}>{t('fill')}</Button>
            <Button disabled={!source} onClick={() => { reset(); setSource(''); }}>{t('clear')}</Button>
          </Stack>
          <Typography variant="body2" color="text.secondary">{t('bounds')}</Typography>
        </Stack>
        <Paper variant="outlined" sx={{ minWidth: 0, p: { xs: 2, sm: 2.5 } }}>
          <Stack spacing={2}>
            <TextField select label={t('mode')} value={mode} SelectProps={{ native: true }}
              onChange={event => { reset(); setMode(event.target.value as Mode); }}>
              {modes.map(key => <option key={key} value={key}>{t(key)}</option>)}
            </TextField>
            <TextField label={t('fields')} InputLabelProps={{ shrink: true }}
              value={fields} placeholder={t(mode === 'text' ? 'textPlaceholder' : 'placeholder')}
              error={!!fields && !rules} helperText={fields && !rules ? t('rules') : undefined}
              onChange={event => { reset(); setFields(event.target.value); }} />
            <Stack spacing={0.75} sx={{ overflowWrap: 'anywhere' }}>
              <Typography fontWeight={600}>{t('rule')}</Typography>
              <Typography variant="body2">
                {mode === 'jsonl' && t('jsonlRule')} {t(mode === 'text' ? 'textRule' : 'jsonRule')}
              </Typography>
              {rules?.some(rule => rule.keys.length > 1) && (
                <Typography variant="body2">{t('alias', { keys: orderKeys.join(', ') })}</Typography>
              )}
              {example && <Typography variant="body2" color="text.secondary">
                {t('example')}: <code>{example}</code> → <code>"A-001"</code>
              </Typography>}
            </Stack>
            {busy ? (
              <Stack direction="row" alignItems="center" spacing={2}>
                <Typography role="status">{t('busy')}</Typography>
                <Button onClick={() => reset('cancelled')}>{t('cancel')}</Button>
              </Stack>
            ) : (
              <Button variant="contained" disabled={!source || !rules} onClick={run}>{t('start')}</Button>
            )}
            {error && <Alert severity={error === 'cancelled' ? 'info' : 'error'}>{t(error)}</Alert>}
          </Stack>
        </Paper>
      </Box>
      {rows.length > 0 && (
        <Paper ref={output} tabIndex={-1} variant="outlined" sx={{ p: { xs: 1.5, md: 2.5 }, minWidth: 0 }}>
          <Results mode={mode} rows={rows} />
        </Paper>
      )}
    </Stack>
  );
}

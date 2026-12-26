import {
  Alert,
  Box,
  Button,
  Paper,
  Stack,
  Typography
} from '@mui/material';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { readBatch, limits, MergeError, type SourceTable } from './service';
import { readPreset } from './review';
import ReviewPanel from './ReviewPanel';
import { useSheetRecipe } from './useSheetRecipe';
import { compareRecipeHeaders } from './workflowRecipe';

export default function ExcelMerge() {
  const { t, i18n } = useTranslation();
  const zh = (i18n.resolvedLanguage ?? i18n.language).startsWith('zh');
  const monthly = window.location.hash === '#desk-monthly-v1';
  const [files, setFiles] = useState<File[]>([]);
  const [result, setResult] = useState<SourceTable[] | null>(null);
  const [preset] = useState(() => readPreset(window.location.hash === '#desk-sheet-recipe-v1' ? '' : window.location.hash));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [manualMapping, setManualMapping] = useState(false);
  const { active: recipePage, waiting, incoming, abandon } = useSheetRecipe();
  const fileInput = useRef<HTMLInputElement>(null);
  const schemaAlert = useRef<HTMLDivElement>(null);
  const msg = (cn: string, en: string) => zh ? cn : en;
  const changes = result && incoming ? compareRecipeHeaders(incoming.recipe, result.map(table => table.headers)) : [];
  const paused = changes.length > 0 && !manualMapping;

  /** 读取完成后把字段变化带入当前视野，小屏也能直接看到停下来的原因。 */
  useEffect(() => {
    if (!paused || !schemaAlert.current) return;
    schemaAlert.current.focus({ preventScroll: true });
    schemaAlert.current.scrollIntoView({ block: 'center' });
  }, [paused]);

  /** 文件改变即丢弃已确认的映射和去重选择，不能下载前一批结果。 */
  function changeFiles(next: File[]) {
    setFiles(next);
    setResult(null);
    setError('');
    setManualMapping(false);
  }

  /** 只在用户确认读取后解析，不自动丢弃不支持的文件。 */
  async function merge() {
    setBusy(true);
    setResult(null);
    setError('');
    try {
      setResult(await readBatch(files));
    } catch (cause) {
      setError(
        cause instanceof MergeError
          ? t(`excelMerge.errors.${cause.issue}`, cause.detail)
          : t('excelMerge.errors.unexpected')
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack
      spacing={3}
      sx={{ maxWidth: 980, mx: 'auto', px: { xs: 2, sm: 3 }, py: 3 }}
    >
      <Paper
        id="excel-merge-upload"
        tabIndex={-1}
        role="region"
        aria-labelledby="excel-merge-upload-title"
        variant="outlined"
        sx={{ p: { xs: 2, sm: 3 }, scrollMarginTop: 96 }}
      >
        <Stack spacing={2} alignItems="flex-start">
          <Typography id="excel-merge-upload-title" variant="h6" component="h2">
            {t('excelMerge.addTitle')}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {t('excelMerge.fileRules')}
          </Typography>
          {monthly && (
            <Alert severity="info">{zh ? '月度分析：读取表格后，请确认日期、分组和金额列。不会自动调用模型。'
              : 'Monthly report: select date, group and amount columns after import. AI is optional.'}</Alert>
          )}
          {preset.desk && (
            <Alert severity={preset.invalid ? 'warning' : 'info'}>
              {t(preset.invalid ? 'excelMerge.invalidPreset' : 'excelMerge.desk')}
            </Alert>
          )}
          {recipePage && (
            <Alert severity={incoming || waiting ? 'info' : 'warning'}>
              {waiting ? msg('正在接收工作台规则…','Receiving Desk rules…') : incoming
                ? msg('我的工具：','My tool: ') + incoming.name + msg('。按原槽位顺序选新文件，读取后核对字段，不会自动导出。','. Pick new files in the saved slot order and review columns before exporting.')
                : msg('未收到规则，不会按普通合并自动继续。','No rules were received. A standard merge will not start automatically.')}
              {!waiting && !incoming && <Button size="small" onClick={abandon}>{msg('转为普通合并','Start a standard merge')}</Button>}
            </Alert>
          )}
          <input
            hidden
            ref={fileInput}
            data-testid="excel-merge-files"
            type="file"
            accept=".xlsx,.csv"
            multiple
            disabled={busy}
            onChange={(event) => {
              changeFiles([...files, ...Array.from(event.target.files ?? [])]);
              event.target.value = '';
            }}
          />
          <Button
            variant="outlined"
            onClick={() => fileInput.current?.click()}
            disabled={busy || files.length >= limits.files}
          >
            {t(files.length ? 'excelMerge.addMore' : 'excelMerge.choose')}
          </Button>
          {files.length > 0 && (
            <Stack
              component="ul"
              spacing={0.5}
              sx={{ width: '100%', p: 0, m: 0, listStyle: 'none' }}
            >
              {files.map((file, i) => (
                <Stack
                  key={i}
                  component="li"
                  direction="row"
                  justifyContent="space-between"
                  alignItems="center"
                  spacing={1}
                >
                  <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                    {file.name}
                  </Typography>
                  <Button
                    size="small"
                    sx={incoming ? { minWidth: 44 } : undefined}
                    disabled={busy}
                    aria-label={t('excelMerge.removeLabel', {
                      file: file.name
                    })}
                    onClick={() => changeFiles(files.filter((_, j) => j !== i))}
                  >
                    {t('excelMerge.remove')}
                  </Button>
                  {incoming && <Stack direction="row">
                    {([-1,1] as const).map(delta => {
                      const name = delta === -1 ? msg('上移','Move up') : msg('下移','Move down');
                      return <Button key={delta} size="small" aria-label={name + ' ' + file.name} sx={{ minWidth: 44 }}
                        disabled={busy || i + delta < 0 || i + delta >= files.length}
                        onClick={() => {
                          const next = files.slice();
                          [next[i], next[i + delta]] = [next[i + delta], next[i]];
                          changeFiles(next);
                        }}>{name}</Button>;
                    })}
                  </Stack>}
                </Stack>
              ))}
            </Stack>
          )}
          <Button
            variant="contained"
            disabled={!files.length || busy || !!result || (recipePage && !incoming)}
            onClick={() => void merge()}
          >
            {monthly && !busy ? (zh ? '读取并核对表格' : 'Read and review') :
              t(busy ? 'excelMerge.working' : files.length === 1 ? 'excelMerge.clean' : 'excelMerge.merge')}
          </Button>
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </Paper>
      {result && paused && (
        <Alert ref={schemaAlert} tabIndex={-1} severity="warning" role="alert">
          <Stack spacing={0.75}>
            <Typography fontWeight={600}>{msg('表头或文件槽位有变化，已暂停套用规则。','Headers or file slots changed. Saved rules are paused.')}</Typography>
            {changes.map(({index,before,next,missing,extra,order}) => <Typography key={index} variant="body2" sx={{ overflowWrap: 'anywhere' }}>
              {msg('文件槽位 ','File slot ') + (index + 1) + '：' +
                (!before ? msg('新增文件。','An extra file.') : !next ? msg('未选择对应文件。','No file selected for this slot.') :
                  order ? msg('字段顺序不同。','Column order changed.') :
                    (missing.length ? msg('缺少：','Missing: ') + missing.join('、') + '。' : '') +
                    (extra.length ? msg('新增：','New: ') + extra.join('、') + '。' : ''))}
            </Typography>)}
            <Typography variant="body2">{msg('可调整新文件顺序，或按新表头重新选择映射和去重列。保存的旧规则不会被覆盖。','Reorder files or review a new column map and deduplication key. Your saved tool will not be overwritten.')}</Typography>
            <Button variant="outlined" sx={{ alignSelf: 'flex-start' }} onClick={() => setManualMapping(true)}>
              {msg('按新表头重新核对','Review the new headers')}
            </Button>
          </Stack>
        </Alert>
      )}
      {result && !paused && <ReviewPanel tables={result}
        preset={manualMapping && incoming ? { ...preset, key: null, trim: incoming.recipe.trim } : preset}
        recipe={incoming && !manualMapping ? incoming.recipe : undefined} inspectMapping={manualMapping} monthly={monthly} />}
      <Box>
        <Typography variant="h6" component="h2">
          {t('excelMerge.rulesTitle')}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {t('excelMerge.rules')}
        </Typography>
      </Box>
    </Stack>
  );
}

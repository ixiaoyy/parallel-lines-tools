import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, Chip, FormControlLabel, IconButton, LinearProgress, Paper, Stack, TextField, Typography } from '@mui/material';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import CloseIcon from '@mui/icons-material/Close';
import { useTranslation } from 'react-i18next';
import type { ToolComponentProps } from '@tools/defineTool';
import { entryName, fromDesk, limits, margins, sourceTypes, validLayout, validPrefix, type Layout } from './layout';
import { organize, productZip, type ProductEntry } from './service';
import Results, { downloadProduct, fileSize, type Say } from './Results';

type Picked = { id: number; file: File };
type Job = 'render' | 'zip';

/** 同一商品的一组文件：先排主图、再核对画布，只提交当前明确的文件与设置快照。 */
export default function ProductPhotos({ title }: ToolComponentProps) {
  const { i18n } = useTranslation();
  const zh = (i18n.resolvedLanguage ?? i18n.language).startsWith('zh');
  const msg: Say = (cn, en) => zh ? cn : en;
  const [prefill] = useState(() => fromDesk(window.location.hash));
  const [layout, setLayout] = useState(prefill.layout);
  const [files, setFiles] = useState<Picked[]>([]);
  const [prefix, setPrefix] = useState('');
  const [entries, setEntries] = useState<ProductEntry[]>([]);
  const [job, setJob] = useState<Job>();
  const [done, setDone] = useState(0);
  const [notice, setNotice] = useState('');
  const id = useRef(0);
  const active = useRef<AbortController>();
  const timer = useRef<number>();
  const chooser = useRef<HTMLInputElement>(null);
  const total = files.reduce((sum, item) => sum + item.file.size, 0);
  // 按完整输入校验；原生 maxLength 会静默截掉粘贴的商品编号尾号，导致不同商品重名。
  const prefixValid = validPrefix(prefix);
  const settingsValid = validLayout(layout) && prefixValid;

  function release() {
    active.current?.abort();
    active.current = undefined;
    window.clearTimeout(timer.current);
  }
  useEffect(() => release, []);

  function invalidate() {
    release();
    setEntries([]);
    setDone(0);
    setJob(undefined);
    setNotice('');
  }

  function update(values: Partial<Layout>) {
    invalidate();
    setLayout(previous => ({ ...previous, ...values }));
  }

  function add(list: File[]) {
    if (active.current || !list.length) return;
    if (list.length + files.length > limits.count || list.reduce((n, file) => n + file.size, total) > limits.totalBytes) {
      setNotice(msg('没有添加新文件：单批最多 20 张，合计最多 100 MiB。','No files added: up to 20 images and 100 MiB per batch.'));
      return;
    }
    const picked = list.map(file => ({ file, id: id.current++ }));
    invalidate();
    setFiles(previous => [...previous, ...picked]);
  }

  function reorder(index: number, step: -1 | 1) {
    const target = index + step;
    if (target < 0 || target >= files.length || active.current) return;
    invalidate();
    const next = files.slice();
    [next[index], next[target]] = [next[target], next[index]];
    setFiles(next);
  }

  function stop(message: string) {
    release();
    setJob(undefined);
    setNotice(message);
  }

  function begin(kind: Job, timedOut: string) {
    const request = new AbortController();
    active.current = request;
    setJob(kind);
    setNotice('');
    timer.current = window.setTimeout(() => {
      if (active.current === request) stop(timedOut);
    }, limits.durationMs);
    return request;
  }

  /** 取消、超时或非当前任务的回调不能恢复旧预览或触发下载。 */
  async function render() {
    if (!files.length || !settingsValid || active.current) return;
    invalidate();
    const request = begin('render', msg('整理超过 2 分钟已停止。请减少图片或目标像素。','Stopped after 2 minutes. Try fewer images or smaller dimensions.'));
    try {
      const result = await organize(files.map(item => item.file), layout, prefix, request.signal, count => {
        if (active.current === request) setDone(count);
      });
      if (active.current === request) setEntries(result);
    } catch {
      if (active.current === request) setNotice(msg('本次未生成成品。请核对图片和画布后再试。','No images were produced. Check the inputs and canvas, then retry.'));
    } finally {
      if (active.current === request) { release(); setJob(undefined); }
    }
  }

  async function zip() {
    if (active.current || !entries.some(entry => 'output' in entry)) return;
    const request = begin('zip', msg('打包超时，成品仍可逐张下载。','ZIP timed out. Individual downloads are still available.'));
    try {
      const blob = await productZip(entries, request.signal);
      if (active.current === request) downloadProduct(blob, (prefix || 'product') + '-images.zip');
    } catch {
      if (active.current === request) setNotice(msg('打包失败，成品仍可逐张下载。','Could not create the ZIP. Individual downloads are still available.'));
    } finally {
      if (active.current === request) { release(); setJob(undefined); }
    }
  }

  return <Stack id="tool" aria-label={title} spacing={2}>
    <Typography color="text.secondary">{msg('把同一商品的主图和详情图整理成一套。原图留在本机，成品另存。','Prepare one product’s cover and detail images. Originals stay in this browser.')}</Typography>
    {prefill.state !== 'none' && <Alert severity={prefill.state === 'ready' ? 'info' : 'warning'}>
      {prefill.state === 'ready' ? msg('已带入工作台规格，选图后可以调整。','Desk settings applied. Review them before processing.')
        : msg('无法读取工作台规格，请手动核对。','Could not read the Desk settings. Review them here.')}
    </Alert>}
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1.12fr 1fr' }, gap: 2, alignItems: 'start' }}>
      <Paper variant="outlined" sx={{ p: { xs: 1.5, sm: 2 }, minWidth: 0 }} onDragOver={event => event.preventDefault()}
        onDrop={event => { event.preventDefault(); add(Array.from(event.dataTransfer.files)); }}>
        <Stack spacing={1.5}>
          <Typography component="h2" variant="h6">{msg('1. 选图与排序','1. Choose and order images')}</Typography>
          <Typography variant="body2" color="text.secondary">
            {msg('第一张是主图。可拖入静态 JPEG、PNG、WebP，最多 20 张、单张 20 MiB、合计 100 MiB。','The first image is the cover. Drop static JPEG, PNG or WebP files: up to 20, 20 MiB each and 100 MiB total.')}
          </Typography>
          <input type="file" multiple hidden disabled={!!job} accept={sourceTypes.join(',')} ref={chooser}
            onChange={event => { add(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
          <Stack direction="row" flexWrap="wrap" gap={0.75} alignItems="center">
            <Button variant="outlined" disabled={!!job} onClick={() => chooser.current?.click()}>
              {files.length ? msg('添加图片','Add images') : msg('选择图片','Choose images')}
            </Button>
            {!!files.length && <Button size="small" disabled={!!job} onClick={() => { invalidate(); setFiles([]); }}>{msg('清空','Clear')}</Button>}
            <Typography variant="body2" color="text.secondary">{files.length}/{limits.count} · {fileSize(total)}</Typography>
          </Stack>
          {!!files.length && <Stack component="ol" spacing={0.75} sx={{ m: 0, p: 0, listStyle: 'none', maxHeight: 376, overflowY: 'auto' }}>
            {files.map(({ id: key, file }, index) => <Stack key={key} component="li" direction="row" gap={0.75} alignItems="center"
              sx={{ p: 1, borderRadius: 1, bgcolor: index === 0 ? 'action.selected' : 'action.hover', flexWrap: 'wrap' }}>
              <Chip size="small" label={index === 0 ? msg('主图','Cover') : String(index + 1).padStart(2,'0')} variant="outlined" />
              <Box sx={{ flex: '1 1 104px', minWidth: 0, overflowWrap: 'anywhere' }}>
                <Typography variant="body2">{file.name}</Typography>
                {prefixValid && <Typography variant="caption" color="text.secondary">{entryName(prefix, index, layout.format)}</Typography>}
              </Box>
              <Stack direction="row">
                <IconButton size="small" disabled={!!job || index === 0} aria-label={msg('上移 ','Move up ') + file.name} onClick={() => reorder(index, -1)}><ArrowUpwardIcon fontSize="small" /></IconButton>
                <IconButton size="small" disabled={!!job || index === files.length - 1} aria-label={msg('下移 ','Move down ') + file.name} onClick={() => reorder(index, 1)}><ArrowDownwardIcon fontSize="small" /></IconButton>
                <IconButton size="small" disabled={!!job} aria-label={msg('移除 ','Remove ') + file.name} onClick={() => {
                  invalidate();
                  setFiles(previous => previous.filter(item => item.id !== key));
                }}><CloseIcon fontSize="small" /></IconButton>
              </Stack>
            </Stack>)}
          </Stack>}
        </Stack>
      </Paper>
      <Paper variant="outlined" sx={{ p: { xs: 1.5, sm: 2 }, minWidth: 0 }}>
        <Stack spacing={1.5}>
          <Typography component="h2" variant="h6">{msg('2. 设置成品规格','2. Set output specifications')}</Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 1 }}>
            <TextField label={msg('宽度（像素）','Width (px)')} size="small" value={layout.width} disabled={!!job}
              inputProps={{ inputMode: 'numeric' }} onChange={event => update({ width: event.target.value })} />
            <TextField label={msg('高度（像素）','Height (px)')} size="small" value={layout.height} disabled={!!job}
              inputProps={{ inputMode: 'numeric' }} onChange={event => update({ height: event.target.value })} />
          </Box>
          <Typography variant="caption" color="text.secondary">{msg('宽高各限 256–2400 像素，等比居中，不裁切。','Width and height: 256–2400 px. Centered without stretching or cropping.')}</Typography>
          {!validLayout(layout) && <Alert severity="warning">{msg('请填写 256–2400 范围内的整数尺寸。','Enter whole-number dimensions from 256 to 2400.')}</Alert>}
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 1 }}>
            <TextField select SelectProps={{ native: true }} label={msg('输出格式','Output format')} size="small" value={layout.format} disabled={!!job}
              onChange={event => update({ format: event.target.value as Layout['format'] })}>
              <option value="jpeg">{msg('JPEG 白底','JPEG · white')}</option>
              <option value="webp">{msg('WebP 白底','WebP · white')}</option>
              <option value="png">{msg('PNG 透明','PNG · transparent')}</option>
            </TextField>
            <TextField select SelectProps={{ native: true }} label={msg('四侧留边','Padding per side')} size="small" value={layout.margin} disabled={!!job}
              onChange={event => update({ margin: Number(event.target.value) })}>
              {margins.map(margin => <option key={margin} value={margin}>{margin}%</option>)}
            </TextField>
          </Box>
          <Typography variant="caption" color="text.secondary">{msg('留边按画布短边计算。白底只填留边和透明区，不会清除原图背景。','Padding uses the shorter side. White fills the padding and transparent areas only; it does not remove the source background.')}</Typography>
          <FormControlLabel control={<Checkbox size="small" disabled={!!job} checked={layout.upscale} onChange={(_, upscale) => update({ upscale })} />}
            label={msg('允许放大小图','Allow upscaling')} />
          <TextField label={msg('文件名前缀（选填）','Filename prefix (optional)')} size="small" value={prefix} disabled={!!job} error={!prefixValid}
            helperText={prefixValid ? msg('例如 SKU-A12，主图将命名为 SKU-A12-01。','For example, SKU-A12 will produce SKU-A12-01 as the cover.')
              : msg('最多 48 个字符，以字母或数字开头，可用中文、字母、数字、短横线和下划线。','Up to 48 letters, numbers, hyphens or underscores. Start with a letter or number.')}
            onChange={event => { invalidate(); setPrefix(event.target.value); }} />
          <Button variant="contained" disabled={!settingsValid || !files.length || !!job} onClick={() => void render()}>{msg('生成商品图预览','Generate product previews')}</Button>
        </Stack>
      </Paper>
    </Box>
    {job && <Stack spacing={1}>
      <LinearProgress variant={job === 'render' ? 'determinate' : 'indeterminate'} value={job === 'render' ? 100 * done / files.length : undefined} />
      <Stack direction="row" gap={1} alignItems="center">
        <Typography role="status">{job === 'render' ? msg('已处理 ','Processed ') + done + '/' + files.length : msg('正在打包…','Making the ZIP…')}</Typography>
        <Button onClick={() => stop(job === 'render' ? msg('已取消整理，未生成成品。','Cancelled. No images were delivered.')
          : msg('已取消打包，仍可逐张下载。','ZIP cancelled. Individual downloads are still available.'))}>{msg('取消','Cancel')}</Button>
      </Stack>
    </Stack>}
    {notice && <Alert severity="warning">{notice}</Alert>}
    {!!entries.length && <Results entries={entries} msg={msg} busy={!!job} onZip={() => void zip()} />}
  </Stack>;
}

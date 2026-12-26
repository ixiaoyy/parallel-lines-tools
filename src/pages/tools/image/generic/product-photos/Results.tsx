import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Chip, Paper, Stack, Typography } from '@mui/material';
import type { Issue, ProductEntry } from './service';

export type Say = (zh: string, en: string) => string;
type Ready = Extract<ProductEntry, { output: File }>;

export function fileSize(size: number) {
  return size < 1024 ? size + ' B' : size < 1024 ** 2 ? (size / 1024).toFixed(1) + ' KiB' : (size / 1024 ** 2).toFixed(2) + ' MiB';
}

export function downloadProduct(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
}

/** 只加载当前核对的一组，换图时释放原图与成品的 Blob 地址。 */
function Preview({ file, caption }: { file: File; caption: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return <Box sx={{ minWidth: 0 }}>
    <Typography variant="body2" sx={{ mb: 0.75 }}>{caption}</Typography>
    {url && <Box component="img" src={url} alt={caption} sx={{
      display: 'block', width: '100%', height: { xs: 152, sm: 260 }, objectFit: 'contain',
      borderRadius: 1, backgroundImage: 'conic-gradient(#80808035 25%,transparent 0 50%,#80808035 0 75%,transparent 0)',
      backgroundSize: '16px 16px'
    }} />}
  </Box>;
}

export default function Results({ entries, msg, busy, onZip }: {
  entries: ProductEntry[];
  msg: Say;
  busy: boolean;
  onZip: () => void;
}) {
  const good = entries.filter((entry): entry is Ready => 'output' in entry);
  const [selected, setSelected] = useState(good[0]?.output.name);
  const comparison = useRef<HTMLDivElement>(null);
  const selectedEntry = good.find(entry => entry.output.name === selected);
  const failures: Record<Issue, string> = {
    type: msg('仅处理静态 JPEG、PNG、WebP。', 'Use a static JPEG, PNG or WebP.'),
    bytes: msg('空文件或单张超过 20 MiB。', 'Empty file or over 20 MiB.'),
    pixels: msg('原图超过安全解码尺寸。', 'Image exceeds the safe decode dimensions.'),
    invalid: msg('无法读取图片，请尝试重新导出原图。', 'Could not read the image. Try exporting the source again.'),
    animation: msg('不处理动画，不会只导出第一帧。', 'Animated images are not flattened to the first frame.'),
    encode: msg('浏览器未成功导出所选格式。', 'Could not encode the selected format.'),
    outputLimit: msg('本批成品已达 120 MiB 限制。', 'This batch has reached its 120 MiB output limit.')
  };
  return <Paper variant="outlined" component="section" aria-label={msg('核对商品图成品','Review product photos')} sx={{ p: { xs: 1.5, sm: 2.5 }, minWidth: 0 }}>
    <Stack spacing={1.5}>
      <Stack direction="row" gap={1} justifyContent="space-between" alignItems="center" flexWrap="wrap">
        <Typography variant="h6" component="h2">{msg('核对与下载','Review and download')} · {good.length}/{entries.length}</Typography>
        <Button variant="contained" disabled={busy || !good.length} onClick={onZip}>{msg('下载成品 ZIP','Download images as ZIP')}</Button>
      </Stack>
      {good.length !== entries.length && <Alert severity="warning">
        {msg('失败项不打包，保留原编号；若 01 失败，不会把详情图当作主图。','Failed items are excluded. Numbers stay fixed; a failed cover is not replaced automatically.')}
      </Alert>}
      {selectedEntry && <Stack spacing={1} ref={comparison} tabIndex={-1} role="group"
        aria-label={msg('原图与成品对照','Original and output comparison')} sx={{ scrollMarginTop: 80 }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: { xs: 1, sm: 2 } }}>
          <Preview file={selectedEntry.input} caption={msg('原图','Original')} />
          <Preview file={selectedEntry.output} caption={msg('成品','Output')} />
        </Box>
        <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{selectedEntry.output.name} · {msg('画布','Canvas')} {selectedEntry.target.join(' × ')} · {msg('图像区域','Image area')} {selectedEntry.content.join(' × ')}</Typography>
        {selectedEntry.small && <Alert severity="info">{msg('原图分辨率偏低。查看成品细节，必要时换用更大的原图。','This source is small. Inspect the result or use a higher-resolution source.')}</Alert>}
      </Stack>}
      <Stack component="ol" spacing={1} sx={{ m: 0, p: 0, listStyle: 'none' }}>
        {entries.map((entry, index) => <Stack component="li" key={index} direction="row" alignItems="center" gap={1} flexWrap="wrap" sx={{ borderTop: 1, borderColor: 'divider', pt: 1 }}>
          <Chip size="small" label={index === 0 ? msg('主图 01','Cover 01') : String(index + 1).padStart(2,'0')} variant="outlined" />
          <Box sx={{ flex: '1 1 155px', minWidth: 0, overflowWrap: 'anywhere' }}>
            <Typography variant="body2">{entry.input.name} · {fileSize(entry.input.size)}</Typography>
            {'output' in entry
              ? <Typography variant="body2" color="text.secondary">{entry.source.join(' × ')} → {entry.target.join(' × ')} · {fileSize(entry.output.size)} · {entry.output.name}</Typography>
              : <Typography variant="body2" color="error.main">{failures[entry.issue]}</Typography>}
          </Box>
          {'output' in entry && <Stack direction="row" gap={0.25}>
            <Button size="small" variant={selected === entry.output.name ? 'outlined' : 'text'}
              aria-pressed={selected === entry.output.name} aria-label={msg('对照 ','Compare ') + entry.output.name}
              onClick={() => {
                setSelected(entry.output.name);
                // 文件较多时，找到的图片可能远离对照区；将键盘焦点和视野移到该区。
                comparison.current?.focus({ preventScroll: true });
                comparison.current?.scrollIntoView({ block: 'start' });
              }}>{msg('对照','Compare')}</Button>
            <Button size="small" disabled={busy} aria-label={msg('下载 ','Download ') + entry.output.name}
              onClick={() => downloadProduct(entry.output, entry.output.name)}>{msg('下载','Download')}</Button>
          </Stack>}
        </Stack>)}
      </Stack>
    </Stack>
  </Paper>;
}

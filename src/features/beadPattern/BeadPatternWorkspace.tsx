import {
  Alert,
  Box,
  Button,
  Chip,
  Divider,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableFooter,
  TableHead,
  TableRow,
  TextField,
  Typography
} from '@mui/material';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent
} from 'react';
import { useTranslation } from 'react-i18next';
import CropSelector from './CropSelector';
import { downloadMaterialsCsv, downloadPatternPng, printPattern } from './exports';
import { getGridSize, loadBeadImage, sampleBeadImage, type LoadedImage } from './image';
import { BEAD_MESSAGES, getMaterialCounts, type BeadPattern, type CropRegion } from './model';
import { ARTKAL_S_COLORS } from './palette';
import { drawPattern, type PatternLayout } from './render';

type ViewMode = 'preview' | 'chart' | 'original';
type ToolMode = 'inspect' | 'paint' | 'erase';

const PALETTE = ARTKAL_S_COLORS;

export default function BeadPatternWorkspace() {
  const { i18n } = useTranslation('translation');
  const zh = (i18n.resolvedLanguage ?? i18n.language ?? 'zh').startsWith('zh');
  const locale = zh ? 'zh-CN' : 'en-US';
  const msg = useCallback((cn: string, en: string) => (zh ? cn : en), [zh]);

  const [source, setSource] = useState<LoadedImage | null>(null);
  const [sourceName, setSourceName] = useState('');
  const [crop, setCrop] = useState<CropRegion>({ x: 0, y: 0, width: 1, height: 1 });
  const [edge, setEdge] = useState(32);
  const [maxColors, setMaxColors] = useState(8);
  const [pattern, setPattern] = useState<BeadPattern | null>(null);
  const [view, setView] = useState<ViewMode>('preview');
  const [tool, setTool] = useState<ToolMode>('inspect');
  const [selectedColor, setSelectedColor] = useState('S13');
  const [highlight, setHighlight] = useState<string | null>(null);
  const [zoom, setZoom] = useState(100);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [stale, setStale] = useState(false);
  const [history, setHistory] = useState<Array<Array<string | null>>>([]);
  const [generationCells, setGenerationCells] = useState<Array<string | null>>([]);
  const [stageWidth, setStageWidth] = useState(600);
  const [focusedCell, setFocusedCell] = useState(0);
  const [canvasFocused, setCanvasFocused] = useState(false);
  const [layout, setLayout] = useState<PatternLayout>({
    cellSize: 12,
    offsetX: 0,
    offsetY: 0,
    width: 0,
    height: 0
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const resultHeadingRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const workerTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const drawFrameRef = useRef(0);
  const imageRequestRef = useRef(0);
  const disposedRef = useRef(false);
  const strokeRef = useRef<Array<string | null> | null>(null);
  const lastPaintIndexRef = useRef(-1);
  const sourceRef = useRef<LoadedImage | null>(null);
  const patternRef = useRef<BeadPattern | null>(null);
  const busyRef = useRef(false);

  const busy = loading || generating;
  sourceRef.current = source;
  patternRef.current = pattern;
  busyRef.current = busy;

  const counts = useMemo(
    () => (pattern ? getMaterialCounts(pattern, PALETTE) : []),
    [pattern]
  );
  const total = useMemo(
    () => counts.reduce((sum, item) => sum + item.count, 0),
    [counts]
  );
  const dimensions = useMemo(
    () => (source ? getGridSize(source.image, crop, edge) : null),
    [source, crop, edge]
  );
  const hasEdits = useMemo(
    () =>
      Boolean(
        pattern && pattern.cells.some((code, index) => code !== generationCells[index])
      ),
    [pattern, generationCells]
  );
  const cellDescription = useMemo(() => {
    if (!pattern) return '';
    const index = Math.min(focusedCell, pattern.cells.length - 1);
    const row = Math.floor(index / pattern.width) + 1;
    const column = (index % pattern.width) + 1;
    const color = pattern.cells[index] ?? msg('空格', 'Empty');
    return msg(`第 ${row} 行，第 ${column} 列 · ${color}`, `Row ${row}, Col ${column} · ${color}`);
  }, [focusedCell, msg, pattern]);

  const selectedHex = useMemo(
    () => PALETTE.find((color) => color.code === selectedColor)?.hex ?? '#000000',
    [selectedColor]
  );

  const canvasSize = useMemo(
    () => ({
      width: `${(layout.width * zoom) / 100}px`,
      height: `${(layout.height * zoom) / 100}px`
    }),
    [layout.height, layout.width, zoom]
  );

  const focusCell = useMemo(() => {
    const width = pattern?.width ?? 1;
    return {
      x: layout.offsetX + (focusedCell % width) * layout.cellSize + 1.5,
      y: layout.offsetY + Math.floor(focusedCell / width) * layout.cellSize + 1.5,
      size: Math.max(2, layout.cellSize - 3)
    };
  }, [focusedCell, layout, pattern?.width]);

  const selectImage = useCallback(
    async (input: File | string, name: string): Promise<LoadedImage | null> => {
      if (busyRef.current) return null;
      const request = ++imageRequestRef.current;
      setLoading(true);
      setError('');
      try {
        const loaded = await loadBeadImage(input);
        if (disposedRef.current || request !== imageRequestRef.current) {
          loaded.release();
          return null;
        }
        sourceRef.current?.release();
        sourceRef.current = loaded;
        setSource(loaded);
        setSourceName(name);
        setCrop({ x: 0, y: 0, width: 1, height: 1 });
        setStale(Boolean(patternRef.current));
        return loaded;
      } catch (reason) {
        if (!disposedRef.current) {
          setError(reason instanceof Error ? reason.message : BEAD_MESSAGES.read);
        }
        return null;
      } finally {
        if (request === imageRequestRef.current) setLoading(false);
      }
    },
    []
  );

  const generateWith = useCallback(
    async (
      targetSource: LoadedImage,
      targetCrop: CropRegion,
      targetEdge: number,
      targetMaxColors: number,
      reveal = true,
      skipConfirm = false
    ) => {
      if (disposedRef.current) return;
      if (!skipConfirm && hasEdits && !window.confirm(BEAD_MESSAGES.replace)) return;
      setGenerating(true);
      setError('');
      try {
        const sampled = sampleBeadImage(targetSource.image, targetCrop, targetEdge);
        const result = await new Promise<BeadPattern>((resolve, reject) => {
          const worker = new Worker(new URL('./algorithm.worker.ts', import.meta.url), {
            type: 'module'
          });
          workerRef.current = worker;
          workerTimerRef.current = setTimeout(
            () => reject(new Error('generation_timeout')),
            20_000
          );
          worker.onerror = () => reject(new Error('generation_worker_failed'));
          worker.onmessage = (
            event: MessageEvent<{ id: number; pattern?: BeadPattern; error?: boolean }>
          ) => {
            if (event.data.error || !event.data.pattern) {
              reject(new Error('generation_failed'));
            } else {
              resolve(event.data.pattern);
            }
          };
          worker.postMessage(
            {
              id: 1,
              width: sampled.width,
              height: sampled.height,
              data: sampled.data,
              maxColors: targetMaxColors
            },
            [sampled.data.buffer]
          );
        });
        if (disposedRef.current) return;
        setPattern(result);
        setGenerationCells(result.cells.slice());
        setHistory([]);
        setTool('inspect');
        setHighlight(null);
        setFocusedCell(0);
        setView('preview');
        setZoom(100);
        setStale(false);
        setSelectedColor(getMaterialCounts(result, PALETTE)[0]?.color.code ?? 'S13');
        if (reveal && window.matchMedia('(max-width: 760px)').matches) {
          resultHeadingRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
        }
      } catch {
        if (!disposedRef.current) setError(BEAD_MESSAGES.generate);
      } finally {
        clearTimeout(workerTimerRef.current);
        workerRef.current?.terminate();
        workerRef.current = null;
        setGenerating(false);
      }
    },
    [hasEdits]
  );

  const generate = useCallback(
    async (reveal = true) => {
      if (!sourceRef.current || busyRef.current || disposedRef.current) return;
      await generateWith(sourceRef.current, crop, edge, maxColors, reveal, false);
    },
    [crop, edge, generateWith, maxColors]
  );

  const useExample = useCallback(
    async (kind: 'pixel' | 'portrait', initial = false) => {
      if (busyRef.current) return;
      const loaded = await selectImage(
        `/tools/bead-pattern/${kind === 'pixel' ? 'pixel-example.svg' : 'portrait-example.webp'}`,
        kind === 'pixel' ? msg('盆栽示例', 'Potted plant example') : msg('人像示例', 'Portrait example')
      );
      if (!loaded || disposedRef.current) return;
      const nextEdge = kind === 'pixel' ? 32 : 64;
      const nextColors = kind === 'pixel' ? 8 : 24;
      const fullCrop: CropRegion = { x: 0, y: 0, width: 1, height: 1 };
      setEdge(nextEdge);
      setMaxColors(nextColors);
      setCrop(fullCrop);
      await generateWith(loaded, fullCrop, nextEdge, nextColors, !initial, initial);
    },
    [generateWith, msg, selectImage]
  );

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) await selectImage(file, file.name);
    event.target.value = '';
  }

  async function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    const file = event.dataTransfer?.files?.[0];
    if (file) await selectImage(file, file.name);
  }

  // Redraw canvas whenever pattern, view, highlight, tool, or stage width changes.
  useEffect(() => {
    if (!canvasRef.current || !pattern || view === 'original') return;
    cancelAnimationFrame(drawFrameRef.current);
    drawFrameRef.current = requestAnimationFrame(() => {
      if (!canvasRef.current || !pattern) return;
      const base = Math.min(
        16,
        Math.max(4, Math.floor((stageWidth - 80) / pattern.width))
      );
      const cellSize = view === 'chart' ? 24 : base;
      const nextLayout = drawPattern(canvasRef.current, pattern, PALETTE, {
        cellSize,
        grid: view === 'chart',
        codes: view === 'chart',
        coordinates: view === 'chart',
        highlight: tool === 'inspect' ? highlight : null
      });
      setLayout(nextLayout);
    });
    return () => cancelAnimationFrame(drawFrameRef.current);
  }, [highlight, pattern, stageWidth, tool, view]);

  useEffect(() => {
    const observer = new ResizeObserver((entries) => {
      setStageWidth(entries[0]?.contentRect.width ?? 600);
    });
    if (stageRef.current) observer.observe(stageRef.current);
    void useExample('pixel', true);
    return () => {
      disposedRef.current = true;
      imageRequestRef.current += 1;
      workerRef.current?.terminate();
      clearTimeout(workerTimerRef.current);
      cancelAnimationFrame(drawFrameRef.current);
      observer.disconnect();
      sourceRef.current?.release();
    };
    // Run only once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function indexAt(event: PointerEvent<HTMLCanvasElement>): number | null {
    if (!canvasRef.current || !pattern || !layout.cellSize) return null;
    const rect = canvasRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const x = Math.floor(
      (((event.clientX - rect.left) * canvasRef.current.width) / rect.width -
        layout.offsetX) /
        layout.cellSize
    );
    const y = Math.floor(
      (((event.clientY - rect.top) * canvasRef.current.height) / rect.height -
        layout.offsetY) /
        layout.cellSize
    );
    return x >= 0 && y >= 0 && x < pattern.width && y < pattern.height
      ? y * pattern.width + x
      : null;
  }

  function paint(index: number) {
    const currentPattern = patternRef.current;
    if (
      !currentPattern ||
      tool === 'inspect' ||
      busy ||
      index === lastPaintIndexRef.current
    ) {
      return;
    }
    const code = tool === 'erase' ? null : selectedColor;
    const width = currentPattern.width;
    const previous = lastPaintIndexRef.current < 0 ? index : lastPaintIndexRef.current;
    let x = previous % width;
    let y = Math.floor(previous / width);
    const endX = index % width;
    const endY = Math.floor(index / width);
    const dx = Math.abs(endX - x);
    const dy = -Math.abs(endY - y);
    const stepX = x < endX ? 1 : -1;
    const stepY = y < endY ? 1 : -1;
    let distance = dx + dy;
    const cells = currentPattern.cells.slice();
    let changed = false;

    for (let steps = 0; steps <= 128; steps += 1) {
      const current = y * width + x;
      if (cells[current] !== code) {
        cells[current] = code;
        changed = true;
      }
      if (x === endX && y === endY) break;
      const doubled = distance * 2;
      if (doubled >= dy) {
        distance += dy;
        x += stepX;
      }
      if (doubled <= dx) {
        distance += dx;
        y += stepY;
      }
    }

    if (changed) {
      if (!strokeRef.current) strokeRef.current = currentPattern.cells.slice();
      const updated = { ...currentPattern, cells };
      patternRef.current = updated;
      setPattern(updated);
    }
    lastPaintIndexRef.current = index;
  }

  function finishStroke() {
    if (strokeRef.current) {
      const snapshot = strokeRef.current;
      setHistory((prev) => [...prev, snapshot].slice(-30));
    }
    strokeRef.current = null;
    lastPaintIndexRef.current = -1;
  }

  function beginStroke(event: PointerEvent<HTMLCanvasElement>) {
    if (busy || event.button !== 0 || !pattern) return;
    const index = indexAt(event);
    if (index === null) return;
    setFocusedCell(index);
    if (tool === 'inspect') {
      setHighlight(pattern.cells[index]);
      return;
    }
    canvasRef.current?.setPointerCapture(event.pointerId);
    lastPaintIndexRef.current = -1;
    paint(index);
  }

  function moveStroke(event: PointerEvent<HTMLCanvasElement>) {
    if (!canvasRef.current?.hasPointerCapture(event.pointerId)) return;
    const index = indexAt(event);
    if (index !== null) {
      setFocusedCell(index);
      paint(index);
    } else {
      lastPaintIndexRef.current = -1;
    }
  }

  function undo() {
    if (!patternRef.current || busy) return;
    finishStroke();
    setHistory((prev) => {
      const last = prev.at(-1);
      if (!last || !patternRef.current) return prev;
      const restored = { ...patternRef.current, cells: last.slice() };
      patternRef.current = restored;
      setPattern(restored);
      return prev.slice(0, -1);
    });
  }

  function onCanvasKey(event: KeyboardEvent<HTMLCanvasElement>) {
    if (!pattern || busy) return;
    const { width, height } = pattern;
    const index = focusedCell;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ', 'Enter'].includes(event.key)) {
      event.preventDefault();
    }
    if (event.key === 'ArrowLeft' && index % width > 0) setFocusedCell(index - 1);
    if (event.key === 'ArrowRight' && index % width < width - 1) setFocusedCell(index + 1);
    if (event.key === 'ArrowUp' && index >= width) setFocusedCell(index - width);
    if (event.key === 'ArrowDown' && index < width * (height - 1)) setFocusedCell(index + width);
    if (event.key === ' ' || event.key === 'Enter') {
      if (tool === 'inspect') {
        setHighlight(pattern.cells[index]);
      } else {
        paint(index);
        finishStroke();
      }
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      undo();
    }
  }

  function selectTool(next: ToolMode) {
    finishStroke();
    setTool(next);
    setHighlight(null);
    if (view === 'original') setView('chart');
  }

  function selectColor(code: string) {
    setSelectedColor(code);
    if (tool === 'inspect') {
      setHighlight((prev) => (prev === code ? null : code));
    }
  }

  async function exportResult(kind: 'preview' | 'chart' | 'csv' | 'print') {
    if (!pattern || busy || exporting) return;
    setExporting(true);
    setError('');
    try {
      if (kind === 'csv') downloadMaterialsCsv(pattern, PALETTE);
      else if (kind === 'print') await printPattern(pattern, PALETTE);
      else await downloadPatternPng(pattern, PALETTE, kind);
    } catch {
      setError(BEAD_MESSAGES.export);
    } finally {
      setExporting(false);
    }
  }

  function updateEdge(next: number) {
    setEdge(next);
    if (pattern) setStale(true);
  }

  function clampEdge() {
    const clamped = Math.min(128, Math.max(8, Math.round(edge) || 48));
    setEdge(clamped);
    if (pattern) setStale(true);
  }

  function updateMaxColors(next: number) {
    setMaxColors(next);
    if (pattern) setStale(true);
  }

  function updateCrop(next: CropRegion) {
    setCrop(next);
    if (pattern) setStale(true);
  }

  return (
    <Stack spacing={3} sx={{ pb: 4 }}>
      <Alert severity="info" variant="outlined">
        {msg(
          '图片仅在你的设备上处理，不上传服务器。支持 Artkal S 官方色卡、裁剪、画笔/橡皮修图、图纸与材料清单导出及打印。',
          'Images are processed locally in your browser and never uploaded. Supports Artkal S palette, cropping, paint/erase editing, PNG/CSV exports, and printing.'
        )}
      </Alert>

      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', lg: '340px minmax(0, 1fr)' },
          gap: 3,
          alignItems: 'start'
        }}
      >
        {/* Left settings panel */}
        <Paper
          component="aside"
          aria-label={msg('图片与生成设置', 'Image and generation settings')}
          variant="outlined"
          sx={{ p: 2.5, borderRadius: 2 }}
        >
          <Stack spacing={3}>
            <Box>
              <Typography component="h2" variant="subtitle1" fontWeight={700} gutterBottom>
                1. {msg('选择图片', 'Choose image')}
              </Typography>
              <Box
                onDragOver={(event) => event.preventDefault()}
                onDrop={onDrop}
                sx={{
                  border: '1px dashed',
                  borderColor: 'divider',
                  borderRadius: 2,
                  p: 2,
                  textAlign: 'center',
                  bgcolor: 'action.hover'
                }}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  aria-label={msg('选择图片', 'Choose image')}
                  disabled={busy}
                  onChange={onFile}
                  style={{ display: 'none' }}
                />
                <Button
                  variant="outlined"
                  disabled={busy}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {msg('选择图片', 'Choose image')}
                </Button>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                  {msg('或将图片拖到这里', 'Or drag an image here')}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {msg('JPG / PNG / WebP · 最大 10 MB', 'JPG / PNG / WebP · Max 10 MB')}
                </Typography>
              </Box>

              <Stack direction="row" spacing={1} sx={{ mt: 1.5 }}>
                <Button
                  fullWidth
                  size="small"
                  variant="outlined"
                  disabled={busy}
                  onClick={() => void useExample('pixel')}
                >
                  {msg('体验简单图案', 'Try pixel art')}
                </Button>
                <Button
                  fullWidth
                  size="small"
                  variant="outlined"
                  disabled={busy}
                  onClick={() => void useExample('portrait')}
                >
                  {msg('体验人像', 'Try portrait')}
                </Button>
              </Stack>

              {source && (
                <Box sx={{ mt: 1.5 }}>
                  <Typography variant="body2" noWrap title={sourceName}>
                    <strong>{sourceName}</strong>{' '}
                    <Typography component="span" variant="caption" color="text.secondary">
                      {source.image.naturalWidth} × {source.image.naturalHeight}
                    </Typography>
                  </Typography>
                  <Box component="details" sx={{ mt: 1 }}>
                    <Box
                      component="summary"
                      sx={{ cursor: 'pointer', fontSize: '0.875rem', fontWeight: 600 }}
                    >
                      {msg('裁剪图片（可选）', 'Crop image (optional)')}
                    </Box>
                    <CropSelector
                      src={source.url}
                      imageWidth={source.image.naturalWidth}
                      imageHeight={source.image.naturalHeight}
                      value={crop}
                      disabled={busy}
                      onChange={updateCrop}
                    />
                  </Box>
                </Box>
              )}
            </Box>

            <Divider />

            <Box>
              <Typography component="h2" variant="subtitle1" fontWeight={700} gutterBottom>
                2. {msg('设置图纸', 'Pattern settings')}
              </Typography>

              <Typography variant="body2" fontWeight={600} sx={{ mb: 0.75 }}>
                {msg('图纸长边（一格对应一颗豆）', 'Longest edge (1 cell = 1 bead)')}
              </Typography>
              <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                {[32, 48, 64].map((size) => (
                  <Button
                    key={size}
                    size="small"
                    variant={edge === size ? 'contained' : 'outlined'}
                    aria-pressed={edge === size}
                    disabled={busy}
                    onClick={() => updateEdge(size)}
                  >
                    {size} {msg('格', 'px')}
                  </Button>
                ))}
                <TextField
                  id="bead-edge"
                  size="small"
                  type="number"
                  value={edge}
                  disabled={busy}
                  onChange={(event) => updateEdge(Number(event.target.value))}
                  onBlur={clampEdge}
                  inputProps={{
                    min: 8,
                    max: 128,
                    step: 1,
                    'aria-label': msg('图纸长边格数', 'Longest edge cells')
                  }}
                  sx={{ width: 80 }}
                />
              </Stack>
              <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 2 }}>
                {msg('格子越多，细节越丰富，也需要更多豆子。', 'More cells preserve more detail and use more beads.')}
              </Typography>

              <FormControl fullWidth size="small" sx={{ mb: 1 }}>
                <InputLabel id="bead-colors-label">
                  {msg('最多使用几种颜色', 'Max colors')}
                </InputLabel>
                <Select
                  labelId="bead-colors-label"
                  id="bead-colors"
                  value={maxColors}
                  label={msg('最多使用几种颜色', 'Max colors')}
                  disabled={busy}
                  onChange={(event) => updateMaxColors(Number(event.target.value))}
                >
                  {[8, 16, 24].map((count) => (
                    <MenuItem key={count} value={count}>
                      {msg(
                        `${count} 种 · ${count === 8 ? '简单图案' : count === 16 ? '日常使用' : '丰富细节'}`,
                        `${count} colors · ${count === 8 ? 'Simple' : count === 16 ? 'Standard' : 'Detailed'}`
                      )}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
              <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 2 }}>
                {msg('自动选色会控制在此数量内，手动改色可增加颜色。', 'Auto quantization stays within this limit; manual painting can add colors.')}
              </Typography>

              <Box
                sx={{
                  p: 1.25,
                  borderRadius: 1.5,
                  bgcolor: 'action.hover',
                  mb: 2
                }}
              >
                <Typography variant="caption" fontWeight={700} display="block">
                  {msg('Artkal S 系列配色', 'Artkal S Palette')}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {msg('采用官方色号。屏幕颜色供参考，请用同一系列的实物豆子核对。', 'Uses official Artkal S codes. Screen colors are approximate.')}
                </Typography>
              </Box>

              <Button
                fullWidth
                variant="contained"
                size="large"
                disabled={!source || busy}
                onClick={() => void generate()}
              >
                {loading
                  ? msg('正在读取图片…', 'Loading image…')
                  : generating
                    ? msg('正在生成图纸…', 'Generating pattern…')
                    : msg('生成图纸', 'Generate pattern')}
              </Button>
              {dimensions && (
                <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
                  {msg(
                    `预计 ${dimensions.width} × ${dimensions.height} 格 · 透明区域留空`,
                    `Estimated ${dimensions.width} × ${dimensions.height} cells · transparent areas stay empty`
                  )}
                </Typography>
              )}
            </Box>
          </Stack>
        </Paper>

        {/* Right result workspace */}
        <Paper
          component="section"
          aria-label={msg('图纸结果', 'Pattern result')}
          variant="outlined"
          sx={{ p: 2.5, borderRadius: 2, minWidth: 0 }}
        >
          <Stack spacing={2}>
            <Stack
              ref={resultHeadingRef}
              direction={{ xs: 'column', sm: 'row' }}
              justifyContent="space-between"
              alignItems={{ xs: 'flex-start', sm: 'center' }}
              spacing={1}
            >
              <Box>
                <Typography variant="caption" color="text.secondary">
                  {msg('你的图纸', 'Your pattern')}
                </Typography>
                <Typography component="h2" variant="h6">
                  {sourceName || msg('从一张图片开始', 'Start with an image')}
                </Typography>
              </Box>
              {pattern && (
                <Stack direction="row" spacing={1} flexWrap="wrap" aria-live="polite">
                  <Chip size="small" label={`${pattern.width} × ${pattern.height} ${msg('格', 'cells')}`} />
                  <Chip size="small" label={`${total.toLocaleString(locale)} ${msg('颗', 'beads')}`} />
                  <Chip size="small" label={`${counts.length} ${msg('色', 'colors')}`} />
                </Stack>
              )}
            </Stack>

            {error && <Alert severity="error">{error}</Alert>}
            {stale && (
              <Alert severity="warning">
                {msg(
                  '图片或参数已调整，点击「生成图纸」更新结果。当前显示和导出仍为上一次图纸。',
                  'Image or settings changed. Click Generate to update. Display and exports still show the previous pattern.'
                )}
              </Alert>
            )}

            {/* View mode and zoom bar */}
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              justifyContent="space-between"
              alignItems={{ xs: 'flex-start', sm: 'center' }}
              spacing={1.5}
            >
              <Stack direction="row" spacing={1} role="group" aria-label={msg('查看方式', 'View mode')}>
                {(
                  [
                    ['preview', msg('效果图', 'Preview')],
                    ['chart', msg('编号图纸', 'Numbered chart')],
                    ['original', msg('原图', 'Original')]
                  ] as const
                ).map(([mode, label]) => (
                  <Button
                    key={mode}
                    size="small"
                    variant={view === mode ? 'contained' : 'outlined'}
                    aria-pressed={view === mode}
                    onClick={() => setView(mode)}
                  >
                    {label}
                  </Button>
                ))}
              </Stack>

              {view !== 'original' && (
                <FormControl size="small" sx={{ minWidth: 110 }}>
                  <InputLabel id="bead-zoom-label">{msg('缩放', 'Zoom')}</InputLabel>
                  <Select
                    labelId="bead-zoom-label"
                    value={zoom}
                    label={msg('缩放', 'Zoom')}
                    onChange={(event) => setZoom(Number(event.target.value))}
                  >
                    {[100, 150, 200, 300].map((value) => (
                      <MenuItem key={value} value={value}>
                        {value}%
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              )}
            </Stack>

            {/* Stage */}
            <Box
              ref={stageRef}
              aria-label={msg('图纸工作区', 'Pattern stage')}
              aria-busy={busy}
              sx={{
                position: 'relative',
                minHeight: 320,
                maxHeight: 560,
                overflow: 'auto',
                border: 1,
                borderColor: 'divider',
                borderRadius: 2,
                p: 2,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                bgcolor: 'background.default'
              }}
            >
              {view === 'original' && source && (
                <Box
                  component="img"
                  src={source.url}
                  alt={msg('当前选择的原图', 'Selected source image')}
                  sx={{ maxWidth: '100%', maxHeight: 480, objectFit: 'contain' }}
                />
              )}

              <Box
                sx={{
                  position: 'relative',
                  display: pattern && view !== 'original' ? 'block' : 'none',
                  ...canvasSize
                }}
              >
                <canvas
                  ref={canvasRef}
                  role="img"
                  aria-label={msg('拼豆图案画布', 'Bead pattern canvas')}
                  aria-describedby="bead-canvas-help"
                  tabIndex={0}
                  onPointerDown={beginStroke}
                  onPointerMove={moveStroke}
                  onPointerUp={finishStroke}
                  onPointerCancel={finishStroke}
                  onLostPointerCapture={finishStroke}
                  onKeyDown={onCanvasKey}
                  onFocus={() => setCanvasFocused(true)}
                  onBlur={() => setCanvasFocused(false)}
                  style={{
                    display: 'block',
                    width: '100%',
                    height: '100%',
                    imageRendering: 'pixelated',
                    touchAction: tool === 'inspect' ? 'auto' : 'none',
                    cursor: tool === 'inspect' ? 'pointer' : 'crosshair'
                  }}
                />
                {canvasFocused && layout.width > 0 && layout.height > 0 && (
                  <svg
                    viewBox={`0 0 ${layout.width} ${layout.height}`}
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      width: '100%',
                      height: '100%',
                      pointerEvents: 'none'
                    }}
                  >
                    <rect
                      x={focusCell.x}
                      y={focusCell.y}
                      width={focusCell.size}
                      height={focusCell.size}
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth={3}
                    />
                    <rect
                      x={focusCell.x}
                      y={focusCell.y}
                      width={focusCell.size}
                      height={focusCell.size}
                      fill="none"
                      stroke="#17202b"
                      strokeWidth={1}
                    />
                  </svg>
                )}
              </Box>

              {!pattern && (
                <Typography color="text.secondary">
                  {busy
                    ? msg('正在准备示例图纸…', 'Preparing example pattern…')
                    : msg('选择图片，或使用示例体验', 'Choose an image or try an example')}
                </Typography>
              )}
              {busy && pattern && (
                <Box
                  role="status"
                  sx={{
                    position: 'absolute',
                    inset: 0,
                    bgcolor: 'rgba(15, 23, 42, 0.35)',
                    color: '#fff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 600
                  }}
                >
                  {loading ? msg('正在读取图片…', 'Loading image…') : msg('正在生成图纸…', 'Generating pattern…')}
                </Box>
              )}
            </Box>

            {/* Editor toolbar */}
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1.5}
              alignItems={{ xs: 'flex-start', sm: 'center' }}
              justifyContent="space-between"
            >
              <Stack direction="row" spacing={1} flexWrap="wrap" role="group" aria-label={msg('编辑工具', 'Editing tools')}>
                <Button
                  size="small"
                  variant={tool === 'inspect' ? 'contained' : 'outlined'}
                  aria-pressed={tool === 'inspect'}
                  disabled={!pattern || busy}
                  onClick={() => selectTool('inspect')}
                >
                  {msg('查看', 'Inspect')}
                </Button>
                <Button
                  size="small"
                  variant={tool === 'paint' ? 'contained' : 'outlined'}
                  aria-pressed={tool === 'paint'}
                  disabled={!pattern || busy}
                  onClick={() => selectTool('paint')}
                >
                  {msg('画笔', 'Paint')}
                </Button>
                <Button
                  size="small"
                  variant={tool === 'erase' ? 'contained' : 'outlined'}
                  aria-pressed={tool === 'erase'}
                  disabled={!pattern || busy}
                  onClick={() => selectTool('erase')}
                >
                  {msg('橡皮', 'Eraser')}
                </Button>
                <Button
                  size="small"
                  variant="outlined"
                  disabled={!history.length || busy}
                  onClick={undo}
                >
                  {msg(`撤销 (${history.length})`, `Undo (${history.length})`)}
                </Button>
              </Stack>

              {tool === 'paint' ? (
                <Stack direction="row" spacing={1} alignItems="center">
                  <Box
                    sx={{
                      width: 24,
                      height: 24,
                      borderRadius: 0.75,
                      border: 1,
                      borderColor: 'divider',
                      bgcolor: selectedHex
                    }}
                  />
                  <FormControl size="small" sx={{ minWidth: 110 }}>
                    <InputLabel id="bead-brush-color-label">
                      {msg('画笔色号', 'Brush color')}
                    </InputLabel>
                    <Select
                      labelId="bead-brush-color-label"
                      value={selectedColor}
                      label={msg('画笔色号', 'Brush color')}
                      onChange={(event) => setSelectedColor(String(event.target.value))}
                    >
                      {PALETTE.map((color) => (
                        <MenuItem key={color.code} value={color.code}>
                          {color.code}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </Stack>
              ) : (
                <Typography variant="caption" color="text.secondary">
                  {cellDescription}
                </Typography>
              )}
            </Stack>

            <Typography id="bead-canvas-help" variant="caption" color="text.secondary">
              {tool === 'inspect'
                ? msg(
                    '点击格子或下方色块，查看同色位置。键盘：方向键移动，回车操作。',
                    'Click a cell or swatch to highlight matching beads. Keyboard: arrow keys + Enter.'
                  )
                : tool === 'paint'
                  ? msg(
                      '选择色号后点按或拖动涂色，可撤销最近 30 次操作。键盘：方向键移动，回车涂色，Ctrl+Z 撤销。',
                      'Click or drag to paint cells. Up to 30 undo steps. Keyboard: arrows + Enter, Ctrl+Z to undo.'
                    )
                  : msg(
                      '点按或拖动擦除，擦除后的格子不再计入用量。',
                      'Click or drag to erase cells. Erased cells are excluded from material counts.'
                    )}
            </Typography>

            {/* Color swatches */}
            {counts.length > 0 && (
              <Stack
                direction="row"
                flexWrap="wrap"
                gap={0.75}
                aria-label={msg('图纸用色', 'Pattern colors')}
              >
                {counts.map((item) => (
                  <Button
                    key={item.color.code}
                    size="small"
                    variant={highlight === item.color.code ? 'contained' : 'outlined'}
                    aria-pressed={highlight === item.color.code}
                    title={`${item.color.code} · ${item.count}`}
                    onClick={() => selectColor(item.color.code)}
                    sx={{ minWidth: 'auto', px: 1, gap: 0.75 }}
                  >
                    <Box
                      component="span"
                      sx={{
                        width: 12,
                        height: 12,
                        borderRadius: '50%',
                        bgcolor: item.color.hex,
                        border: '1px solid rgba(0,0,0,0.2)',
                        display: 'inline-block'
                      }}
                    />
                    {item.color.code}
                  </Button>
                ))}
                {highlight && (
                  <Button size="small" onClick={() => setHighlight(null)}>
                    {msg('取消突出', 'Clear highlight')}
                  </Button>
                )}
              </Stack>
            )}

            {/* Export buttons */}
            <Stack direction="row" flexWrap="wrap" gap={1}>
              <Button
                variant="contained"
                disabled={!pattern || busy || exporting}
                onClick={() => void exportResult('chart')}
              >
                {msg('下载图纸', 'Download chart PNG')}
              </Button>
              <Button
                variant="outlined"
                disabled={!pattern || busy || exporting}
                onClick={() => void exportResult('preview')}
              >
                {msg('下载效果图', 'Download preview PNG')}
              </Button>
              <Button
                variant="outlined"
                disabled={!pattern || busy || exporting}
                onClick={() => void exportResult('csv')}
              >
                {msg('导出材料清单', 'Export materials CSV')}
              </Button>
              <Button
                variant="outlined"
                disabled={!pattern || busy || exporting}
                onClick={() => void exportResult('print')}
              >
                {msg('打印 / 另存 PDF', 'Print / Save PDF')}
              </Button>
            </Stack>

            {/* Materials table */}
            <Box component="details" open>
              <Box
                component="summary"
                sx={{ cursor: 'pointer', fontWeight: 600, mb: 1 }}
              >
                {msg('材料清单', 'Materials list')} ·{' '}
                {msg(
                  `${counts.length} 种颜色，共 ${total.toLocaleString(locale)} 颗`,
                  `${counts.length} colors, ${total.toLocaleString(locale)} beads`
                )}
              </Box>
              <TableContainer component={Paper} variant="outlined" sx={{ maxHeight: 280 }}>
                <Table size="small" stickyHeader aria-label={msg('材料清单', 'Materials list')}>
                  <TableHead>
                    <TableRow>
                      <TableCell>{msg('颜色', 'Color')}</TableCell>
                      <TableCell>{msg('Artkal S 色号', 'Artkal S Code')}</TableCell>
                      <TableCell align="right">{msg('所需颗数', 'Count')}</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {counts.map((item) => (
                      <TableRow key={item.color.code}>
                        <TableCell>
                          <Box
                            component="span"
                            sx={{
                              display: 'inline-block',
                              width: 18,
                              height: 18,
                              borderRadius: 0.75,
                              bgcolor: item.color.hex,
                              border: '1px solid rgba(0,0,0,0.2)',
                              verticalAlign: 'middle'
                            }}
                          />
                        </TableCell>
                        <TableCell>{item.color.code}</TableCell>
                        <TableCell align="right">{item.count}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell colSpan={2}>
                        <strong>{msg('合计（不含空格）', 'Total (excluding empty)')}</strong>
                      </TableCell>
                      <TableCell align="right">
                        <strong>{total}</strong>
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              </TableContainer>
              <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.75 }}>
                {msg('用量以当前图纸为准，不额外计入备用豆。', 'Counts reflect the current grid without extra spare beads.')}
              </Typography>
            </Box>
          </Stack>
        </Paper>
      </Box>

      {/* Beginner guide & open-source attribution */}
      <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 2 }}>
        <Typography component="h2" variant="subtitle1" fontWeight={700} gutterBottom>
          {msg('第一次接触拼豆？', 'New to fuse beads?')}
        </Typography>
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' },
            gap: 2
          }}
        >
          <Typography variant="body2" color="text.secondary">
            <strong>{msg('一格，一颗豆：', 'One cell, one bead: ')}</strong>
            {msg(
              '拼豆是把彩色小塑料珠排列成图案。编号图纸告诉你每个位置放哪一种颜色，空格表示不用放。',
              'Each grid cell corresponds to one fuse bead. Blank cells remain empty.'
            )}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            <strong>{msg('从简单图案开始：', 'Start simple: ')}</strong>
            {msg(
              '轮廓清楚、背景简单的图片更容易辨认。真人照片建议先裁近人物，再增加格数和颜色。',
              'Clear silhouettes work best. For portraits, crop tightly before increasing size and colors.'
            )}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            <strong>{msg('按图纸准备材料：', 'Prepare materials: ')}</strong>
            {msg(
              '材料清单写明 Artkal S 色号和数量。打印图用于对照坐标摆豆，未校准为拼板的等比例垫图。',
              'Materials list Artkal S codes and bead counts. Printed charts are reference guides, not 1:1 pegboard templates.'
            )}
          </Typography>
        </Box>
        <Box component="details" sx={{ mt: 2, fontSize: '0.875rem', color: 'text.secondary' }}>
          <Box component="summary" sx={{ cursor: 'pointer', fontWeight: 600 }}>
            {msg('色卡、示例与开源说明', 'Palette, examples & open-source attribution')}
          </Box>
          <Stack spacing={0.75} sx={{ mt: 1 }}>
            <Typography variant="caption">
              色卡来自{' '}
              <a
                href="https://www.artkalfusebeads.com/pages/s-color-chart"
                target="_blank"
                rel="noopener noreferrer"
              >
                Artkal 官方 RGB 色卡
              </a>
              ，不包含缺少 RGB 数据的金属色。屏幕、打印和实物颜色可能存在差异。
            </Typography>
            <Typography variant="caption">
              盆栽示例为本站手绘；人像示例为 NASA / Eileen Collins，由 scikit-image 提供，仅用于图像转换演示。
            </Typography>
            <Typography variant="caption">
              颜色算法参考并局部复用{' '}
              <a
                href="https://github.com/Jett-Wu/Perler_Beads_Generator"
                target="_blank"
                rel="noopener noreferrer"
              >
                Jett-Wu / Perler Beads Generator
              </a>
              （MIT）。{' '}
              <a href="/tools/bead-pattern/OPEN_SOURCE.md" target="_blank" rel="noopener noreferrer">
                开源归属
              </a>{' '}
              ·{' '}
              <a href="/tools/bead-pattern/SOURCES.md" target="_blank" rel="noopener noreferrer">
                素材来源
              </a>
            </Typography>
          </Stack>
        </Box>
      </Paper>
    </Stack>
  );
}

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
import { downloadMaterialsCsv, downloadPatternPng, printPattern } from './exports';
import { getGridSize, loadBeadImage, sampleBeadImage, type LoadedImage } from './image';
import { BEAD_MESSAGES, getMaterialCounts, type BeadPattern, type CropRegion } from './model';
import { ARTKAL_S_COLORS } from './palette';
import { drawPattern, type PatternLayout } from './render';

type ViewMode = 'preview' | 'chart' | 'original';
type ToolMode = 'inspect' | 'paint' | 'erase';

const PALETTE = ARTKAL_S_COLORS;

/** 拼豆工作台的单一状态入口；视图复用同一份图纸、编辑历史和导出操作。 */
export function useBeadPatternWorkspace() {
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

  return {
    msg, locale, source, sourceName, crop, edge, maxColors, pattern,
    view, tool, selectedColor, highlight, zoom, error, loading, generating, exporting, stale,
    history, canvasFocused, layout, canvasRef, stageRef, resultHeadingRef, fileInputRef,
    busy, counts, total, dimensions, cellDescription, selectedHex, canvasSize, focusCell,
    generate, useExample, onFile, onDrop, finishStroke, beginStroke, moveStroke, undo,
    onCanvasKey, selectTool, selectColor, exportResult, updateEdge, clampEdge, updateMaxColors, updateCrop,
    setView, setZoom, setHighlight, setSelectedColor, setCanvasFocused,
  };
}

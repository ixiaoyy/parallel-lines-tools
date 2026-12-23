import { Box, Button, Stack, TextField, Typography } from '@mui/material';
import { useRef, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { CropRegion } from './model';

interface CropSelectorProps {
  src: string;
  imageWidth: number;
  imageHeight: number;
  value: CropRegion;
  disabled?: boolean;
  onChange: (value: CropRegion) => void;
}

export default function CropSelector({
  src,
  imageWidth,
  imageHeight,
  value,
  disabled = false,
  onChange
}: CropSelectorProps) {
  const { i18n } = useTranslation('translation');
  const zh = (i18n.resolvedLanguage ?? i18n.language ?? 'zh').startsWith('zh');
  const msg = (cn: string, en: string) => (zh ? cn : en);

  const frameRef = useRef<HTMLDivElement | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const beforeRef = useRef<CropRegion | null>(null);

  function point(event: PointerEvent<HTMLDivElement>) {
    const rect = frameRef.current!.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height))
    };
  }

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (disabled || event.button !== 0 || !frameRef.current) return;
    startRef.current = point(event);
    beforeRef.current = { ...value };
    frameRef.current.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    if (!startRef.current) return;
    const end = point(event);
    const width = Math.abs(end.x - startRef.current.x);
    const height = Math.abs(end.y - startRef.current.y);
    if (width < 0.02 || height < 0.02) return;
    onChange({
      x: Math.min(startRef.current.x, end.x),
      y: Math.min(startRef.current.y, end.y),
      width,
      height
    });
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    if (!startRef.current) return;
    if (event.type === 'pointercancel' && beforeRef.current) {
      onChange(beforeRef.current);
    }
    startRef.current = null;
    beforeRef.current = null;
    if (frameRef.current?.hasPointerCapture(event.pointerId)) {
      frameRef.current.releasePointerCapture(event.pointerId);
    }
  }

  function fullImage() {
    onChange({ x: 0, y: 0, width: 1, height: 1 });
  }

  function square() {
    const size = Math.min(imageWidth, imageHeight);
    const width = size / imageWidth;
    const height = size / imageHeight;
    onChange({
      x: (1 - width) / 2,
      y: (1 - height) / 2,
      width,
      height
    });
  }

  function setPart(key: keyof CropRegion, rawValue: string) {
    const numeric = Number(rawValue) / 100;
    if (!Number.isFinite(numeric)) return;
    const next = { ...value };
    if (key === 'x') next.x = Math.min(1 - next.width, Math.max(0, numeric));
    if (key === 'y') next.y = Math.min(1 - next.height, Math.max(0, numeric));
    if (key === 'width') next.width = Math.min(1 - next.x, Math.max(0.02, numeric));
    if (key === 'height') next.height = Math.min(1 - next.y, Math.max(0.02, numeric));
    onChange(next);
  }

  const parts: Array<{ key: keyof CropRegion; label: string }> = [
    { key: 'x', label: msg('左边距', 'Left') },
    { key: 'y', label: msg('上边距', 'Top') },
    { key: 'width', label: msg('宽度', 'Width') },
    { key: 'height', label: msg('高度', 'Height') }
  ];

  return (
    <Stack spacing={1.25} sx={{ mt: 1 }}>
      <Box
        ref={frameRef}
        onPointerDown={begin}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        sx={{
          position: 'relative',
          display: 'inline-block',
          width: '100%',
          userSelect: 'none',
          touchAction: 'none',
          cursor: disabled ? 'default' : 'crosshair',
          opacity: disabled ? 0.6 : 1,
          borderRadius: 1,
          overflow: 'hidden',
          border: 1,
          borderColor: 'divider'
        }}
      >
        <Box
          component="img"
          src={src}
          alt={msg('原图与当前取景范围', 'Source image and crop area')}
          draggable={false}
          sx={{ display: 'block', width: '100%', height: 'auto' }}
        />
        <Box
          data-testid="bead-crop-selection"
          sx={{
            position: 'absolute',
            left: `${value.x * 100}%`,
            top: `${value.y * 100}%`,
            width: `${value.width * 100}%`,
            height: `${value.height * 100}%`,
            border: '2px solid #2563eb',
            boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.42)',
            pointerEvents: 'none',
            boxSizing: 'border-box'
          }}
        />
      </Box>
      <Typography variant="caption" color="text.secondary">
        {msg('拖动框选要保留的区域，让主体更突出。', 'Drag to select the area to keep.')}
      </Typography>
      <Stack direction="row" spacing={1}>
        <Button size="small" variant="outlined" disabled={disabled} onClick={fullImage}>
          {msg('保留整图', 'Full image')}
        </Button>
        <Button size="small" variant="outlined" disabled={disabled} onClick={square}>
          {msg('居中正方形', 'Center square')}
        </Button>
      </Stack>
      <Box component="details" sx={{ fontSize: '0.875rem' }}>
        <Box component="summary" sx={{ cursor: 'pointer', color: 'text.secondary' }}>
          {msg('精确调整取景', 'Adjust crop precisely')}
        </Box>
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: 1,
            mt: 1
          }}
        >
          {parts.map((item) => (
            <TextField
              key={item.key}
              size="small"
              type="number"
              label={`${item.label} %`}
              disabled={disabled}
              value={Math.round(value[item.key] * 100)}
              inputProps={{
                min: 0,
                max: 100,
                'aria-label': msg(`取景${item.label}百分比`, `Crop ${item.label} percent`)
              }}
              onChange={(event) => setPart(item.key, event.target.value)}
            />
          ))}
        </Box>
      </Box>
    </Stack>
  );
}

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
import CropSelector from './CropSelector';
import BeadPatternGuide from './BeadPatternGuide';
import { ARTKAL_S_COLORS as PALETTE } from './palette';
import { useBeadPatternWorkspace } from './useBeadPatternWorkspace';

export default function BeadPatternWorkspace() {
  const {
    msg, locale, source, sourceName, crop, edge, maxColors, pattern,
    view, tool, selectedColor, highlight, zoom, error, loading, generating, exporting, stale,
    history, canvasFocused, layout, canvasRef, stageRef, resultHeadingRef, fileInputRef,
    busy, counts, total, dimensions, cellDescription, selectedHex, canvasSize, focusCell,
    generate, useExample, onFile, onDrop, finishStroke, beginStroke, moveStroke, undo,
    onCanvasKey, selectTool, selectColor, exportResult, updateEdge, clampEdge, updateMaxColors, updateCrop,
    setView, setZoom, setHighlight, setSelectedColor, setCanvasFocused,
  } = useBeadPatternWorkspace();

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

      <BeadPatternGuide msg={msg} />
    </Stack>
  );
}

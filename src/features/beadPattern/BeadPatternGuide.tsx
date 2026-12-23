import { Box, Paper, Stack, Typography } from '@mui/material';

/** 展示用法和素材归属，不读取或修改当前工作图纸。 */
export default function BeadPatternGuide({ msg }: { msg: (cn: string, en: string) => string }) {
  return (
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
  );
}

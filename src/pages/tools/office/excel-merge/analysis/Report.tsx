import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Stack, Typography } from '@mui/material';
import Preview from '../Preview';
import { previewValue } from '../service';
import { buildReport, issueLabel } from './workbook';
import type { Analysis, Total } from './monthly';
import Explanation from './Explanation';

/** 金额展示与导出的整数分同源；只有上月金额为正时显示百分比。 */
function money(cents: number) {
  return (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function change(row: Total) {
  if (!row.prior || row.delta === undefined) return '—';
  return (row.delta > 0 ? '+' : '') + money(row.delta) + (row.prior.cents > 0 ?
    ' (' + (row.delta / row.prior.cents * 100).toFixed(2) + '%)' : '');
}

/** 预览最多 12 个实际月份，正负金额使用相同的比例与零轴。 */
function MonthBars({ months, zh }: { months: Total[]; zh: boolean }) {
  const points = months.slice(-12);
  const min = Math.min(0, ...points.map(r => r.cents));
  const max = Math.max(0, ...points.map(r => r.cents));
  const span = max - min || 1;
  return (
    <Stack spacing={1} role="group" aria-label={zh ? '月度金额图' : 'Monthly amounts'}>
      {points.map(row => (
        <Box key={row.month} sx={{
          display: 'grid', columnGap: 1.25, alignItems: 'center', fontVariantNumeric: 'tabular-nums',
          gridTemplateColumns: { xs: 'auto 1fr', sm: '78px 1fr minmax(120px, auto) minmax(165px, auto)' }
        }}>
          <Typography variant="body2">{row.month}</Typography>
          <Box sx={{ position: 'relative', height: 14, bgcolor: 'action.hover',
            gridColumn: { xs: '1/-1', sm: 'auto' }, gridRow: { xs: 2, sm: 'auto' } }}>
            <Box sx={{ position: 'absolute', height: 1, bgcolor: row.cents < 0 ? 'warning.main' : 'primary.main',
              left: (Math.min(row.cents, 0) - min) * 100 / span + '%',
              width: Math.abs(row.cents) * 100 / span + '%' }} />
          </Box>
          <Typography align="right" variant="body2" fontWeight={600}>{money(row.cents)}</Typography>
          <Typography align="right" variant="body2" color="text.secondary"
            sx={{ gridColumn: { xs: '1/-1', sm: 'auto' } }}>{zh ? '环比 ' : 'Change '}{change(row)}</Typography>
        </Box>
      ))}
    </Stack>
  );
}

/** 可选解读和工作簿均与当前快照绑定，切换列或规则后不接收旧文件。 */
export default function Report({ data, zh }: { data: Analysis; zh: boolean }) {
  const msg = (cn: string, en: string) => zh ? cn : en;
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const version = useRef(0);
  useEffect(() => () => { version.current++; }, []);
  const top = data.declines[0];

  /** 不将模型内容当公式。只有完整压缩包就绪且本页仍有效时才允许下载。 */
  async function download() {
    if (saving) return;
    const own = ++version.current;
    setFailed(false);
    setSaving(true);
    try {
      const file = await buildReport(data, notes, zh);
      if (version.current !== own) return;
      const url = URL.createObjectURL(new Blob([file], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      }));
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      const link = document.createElement('a');
      link.href = url;
      link.download = msg('月度分析报告.xlsx', 'monthly-report.xlsx');
      link.click();
    } catch {
      if (version.current === own) setFailed(true);
    } finally {
      if (version.current === own) setSaving(false);
    }
  }

  const details = data.skipped.map(item => [
    { value: item.file }, { value: item.line }, { value: previewValue(item.date) },
    { value: previewValue(item.item) }, { value: previewValue(item.amount) },
    { value: issueLabel(item.reason, zh) }
  ]);
  const comparison = (rows: Total[]) => ({
    headers: zh ? ['月份', '商品 / 分组', '代号', '本月', '上月', '环比增减', '追溯表行号']
      : ['Month', 'Group', 'ID', 'Amount', 'Previous', 'Change', 'Source sheet rows'],
    rows: rows.map(row => [
      { value: row.month }, { value: row.name || msg('全部', 'All') }, { value: 'P' + row.code },
      { value: money(row.cents) }, { value: row.prior ? money(row.prior.cents) : '—' },
      { value: change(row) }, { value: row.firstRow + '–' + (row.firstRow + row.entries.length - 1) }
    ])
  });

  return (
    <Stack spacing={2} className="monthly-report">
      <Typography role="status" fontWeight={600}>
        {msg('输入', 'Input')} {data.input} · {msg('计入', 'Included')} {data.included.length} · {msg('未计入', 'Excluded')} {details.length}
      </Typography>
      {!!details.length && (
        <details>
          <summary style={{ cursor: 'pointer' }}>
            {msg('核对未计入的记录', 'Inspect excluded rows')} · {msg('异常', 'Invalid')} {details.length - data.removed}
            {' / '}{msg('去重移出', 'Deduplicated')} {data.removed}
          </summary>
          <Preview title={msg('未计入', 'Excluded')} sheet={{
            headers: zh ? ['来源文件', '原行', '日期', '分组', '金额', '原因'] :
              ['File', 'Row', 'Date', 'Group', 'Amount', 'Reason'], rows: details
          }} />
        </details>
      )}
      {!data.months.length ? (
        <Alert severity="warning">{msg('没有可汇总的记录。请核对列选择与未计入的行。', 'No valid data. Check your columns and excluded rows.')}</Alert>
      ) : (
        <>
          <Typography variant="subtitle1" fontWeight={600}>{msg('月度金额 · 最近 12 期', 'Monthly amounts · last 12 periods')}</Typography>
          <MonthBars months={data.months} zh={zh} />
          <Typography color="text.secondary" variant="body2">
            {msg('只比较相邻自然月。无可比月份时显示 —，上月金额不为正时不显示变化率。', 'Only consecutive calendar months are compared. No percentage for a non-positive base.')}
          </Typography>
          {data.fields.group && (
            top ? (
              <>
                <Typography sx={{ overflowWrap: 'anywhere' }} fontWeight={600}>
                  {msg('全期最大月度降额', 'Largest monthly drop')} · {top.name} · {top.month} · {money(-top.delta!)}
                </Typography>
                <Preview title={msg('按下降金额排序', 'Ranked by absolute decrease')} sheet={comparison(data.declines)} />
              </>
            ) : <Typography>{msg('没有相邻月份可比的下降记录。', 'No decreases across comparable months.')}</Typography>
          )}
          <details>
            <summary style={{ cursor: 'pointer' }}>{msg('核对全部分组与原行', 'Review groups and source rows')}</summary>
            <Preview title={msg('分组对比', 'Groups')} sheet={comparison(data.products)} />
            <Preview title={msg('原行追溯', 'Source')} sheet={{
              headers: zh ? ['追溯表行号', '来源文件', '原行', '日期', '分组', '金额'] :
                ['Report row', 'File', 'Row', 'Date', 'Group', 'Amount'],
              rows: data.included.map((entry, index) => [
                { value: index + 2 }, { value: entry.file }, { value: entry.line },
                { value: previewValue(entry.date) }, { value: entry.name }, { value: money(entry.cents) }
              ])
            }} />
          </details>
          <Explanation data={data} zh={zh} value={notes} onChange={text => {
            version.current++;
            setSaving(false);
            setNotes(text);
          }} />
          <Button variant="contained" disabled={saving} onClick={download}>
            {saving ? msg('正在生成…', 'Exporting…') : msg('下载带图表的 Excel 报告', 'Download Excel report with chart')}
          </Button>
          {failed && <Alert severity="error">{msg('报告导出失败，请减少数据量后再试。', 'Export failed. Try a smaller batch.')}</Alert>}
        </>
      )}
    </Stack>
  );
}

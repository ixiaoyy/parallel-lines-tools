import { useState } from 'react';
import { Alert, Box, Button, Paper, Stack, TextField, Typography } from '@mui/material';
import { analyze, type Analysis, type Columns, type Reviewed } from './monthly';
import Report from './Report';

/** 只有唯一、明确的候选才预填，重名或缺少列时让用户选择。 */
function suggest(names: string[], pattern: RegExp, none = -1) {
  const matches = names.map((name, i) => pattern.test(name) ? i : -1).filter(i => i >= 0);
  return matches.length === 1 ? matches[0] : none;
}

/** 在已确认的合并、清洗结果上选择统计口径。改列即卸载旧报告和解读通道。 */
export default function AnalysisPanel({ data, zh }: { data: Reviewed; zh: boolean }) {
  const names = data.result.headers.slice(0, -1);
  const msg = (cn: string, en: string) => zh ? cn : en;
  const [date, setDate] = useState(() => suggest(names, /^(日期|销售日期|月份|交易日期|订单日期|下单日期|年月|date|month|order date|下单时间|订单时间|交易时间|销售时间|order time)$/i));
  const [group, setGroup] = useState(() => suggest(names, /^(商品|商品名称|商品编号|商品名|产品|产品名称|品类|项目|部门|分类|product|item|sku|group|category)$/i, -2));
  const [amount, setAmount] = useState(() => suggest(names, /^(金额|销售额|销售金额|收入|支出|费用|实付金额|金额\(元\)|金额（元）|sales|amount|revenue)$/i));
  const [report, setReport] = useState<Analysis>();
  const [error, setError] = useState('');
  const chosen = date >= 0 && group >= -1 && amount >= 0;
  const collision = chosen && new Set([date, group, amount]).size !== 3;

  /** 只有用户确认后才汇总；不猜测未勾选的列或自动调用模型。 */
  function calculate(columns: Columns) {
    setError('');
    try {
      setReport(analyze(data, columns));
    } catch (error) {
      setError(error instanceof Error && error.message === 'overflow'
        ? msg('金额绝对值合计超过可精确导出的 15 位整数分，请减少数据量或核对单位。', 'The absolute total exceeds 15 digits in cents. Reduce the batch or verify the units.')
        : msg('无法按指定列分析，请检查数据和列选择。', 'Check the selected columns and data.'));
    }
  }

  return (
    <Paper component="section" aria-label={msg('月度分析', 'Monthly analysis')} variant="outlined"
      sx={{ p: { xs: 1.75, md: 2.5 }, minWidth: 0 }}>
      <Stack spacing={2}>
        <Typography variant="h6" component="h2">{msg('月度分析与报告', 'Monthly analysis and report')}</Typography>
        <Typography variant="body2" color="text.secondary">
          {msg('按自然月汇总，缺月不补零。可用年-月、完整日期或 Excel 日期。日期后可带时分秒，带时区的时间请先统一为本地时间。金额用同一单位，最多两位小数。', 'Use YYYY-MM, a full date with optional local time, or an Excel date. Convert zoned times first. Use one unit and up to two decimals. Missing months are not zeros.')}
        </Typography>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(3, minmax(0, 1fr))' }, gap: 1.5 }}>
          {[
            { label: msg('日期列', 'Date column'), value: date, update: setDate },
            { label: msg('商品或分组列', 'Product or group'), value: group, update: setGroup },
            { label: msg('金额列', 'Amount column'), value: amount, update: setAmount }
          ].map(({ label, value, update }, i) => (
            <TextField key={label} select size="small" SelectProps={{ native: true }} label={label}
              value={value} onChange={event => {
                setReport(undefined);
                setError('');
                update(Number(event.target.value));
              }}>
              <option value={i === 1 ? -2 : -1} disabled>{msg('请选择', 'Choose column')}</option>
              {i === 1 && <option value={-1}>{msg('只看总额，不分组', 'Totals only')}</option>}
              {names.map((name, id) => <option key={id} value={id}>{name}</option>)}
            </TextField>
          ))}
        </Box>
        {collision && <Alert severity="warning">{msg('请为日期、分组和金额选择不同的列。', 'Select distinct columns.')}</Alert>}
        {error && <Alert severity="error">{error}</Alert>}
        {!report && (
          <Button variant="contained" disabled={!chosen || collision} onClick={() => calculate({ date, amount, group })}>
            {msg('在本机生成报告', 'Generate report locally')}
          </Button>
        )}
        {report && <Report data={report} zh={zh} />}
      </Stack>
    </Paper>
  );
}

import { utils, write, type CellObject } from 'xlsx';
import { previewValue } from '../service';
import { addMonthlyChart } from './chart';
import type { Analysis, Entry, Exclusion, Total } from './monthly';

const currency = '#,##0.00;[Red]-#,##0.00;0.00';
const formula = (f: string, v: number, z = currency): CellObject => ({ t: 'n', f, v, z });

/** 每个分组在追溯表中占连续行，按整数分相加，跨缺失月份或上月非正时不制造百分比。 */
function metrics(total: Total, row: number, sourceName: string, grouped: boolean) {
  const last = total.firstRow + total.entries.length - 1;
  const ref = "'" + sourceName + "'!H" + total.firstRow + ':H' + last;
  const amount = formula('SUM(' + ref + ')/100', total.cents / 100);
  const current = grouped ? 'D' : 'B';
  const previous = grouped ? 'E' : 'C';
  const change = grouped ? 'F' : 'D';
  const cells: (CellObject | string | number | null)[] = [amount];
  if (total.prior && total.delta !== undefined) {
    cells.push(formula(current + total.prior.row, total.prior.cents / 100));
    cells.push(formula('ROUND(' + current + row + '-' + previous + row + ',2)', total.delta / 100));
    cells.push(total.prior.cents > 0 ?
      formula(change + row + '/' + previous + row, total.delta / total.prior.cents, '0.00%') : null);
  } else cells.push(null, null, null);
  cells.push(formula('COUNT(' + ref + ')', total.entries.length, '0'), total.firstRow + '–' + last);
  return cells;
}

/** 为界面和报告共用同一套排除原因，绝不把错误值当作零。 */
export function issueLabel(reason: Exclusion, zh: boolean) {
  const labels = {
    date: ['日期无效', 'Invalid date'],
    group: ['分组缺失', 'Missing group'],
    amount: ['金额无效或精度超限', 'Invalid amount or precision'],
    formula: ['公式无缓存值', 'Missing formula result'],
    cellError: ['单元格错误', 'Cell error'],
    removed: ['按去重规则移出', 'Removed by deduplication']
  };
  return labels[reason][zh ? 0 : 1];
}

/** 五张表共用本次计算快照。来源、分组名和解读按普通文本写入，只有程序构建的公式可计算。 */
export async function buildReport(data: Analysis, explanation: string, zh: boolean) {
  if (!data.included.length) throw new Error('noRows');
  const msg = (cn: string, en: string) => zh ? cn : en;
  const book = utils.book_new();
  const sourceName = msg('原行追溯', 'Source');
  const names = zh
    ? ['本月金额', '上月金额', '环比增减', '环比变化率', '笔数', '追溯表行号']
    : ['Amount', 'Previous', 'Change', 'Change %', 'Records', 'Source sheet rows'];
  const month = msg('月份', 'Month');
  const group = msg('分组', 'Group');
  const sourceCols = zh ? ['来源文件', '原行', '日期原值', '分组原值', '金额原值']
    : ['File', 'Row', 'Date input', 'Group input', 'Amount input'];
  const raw = (r: Entry) => [r.file, r.line, previewValue(r.date), previewValue(r.item), previewValue(r.amount)];
  const append = (title: string, rows: unknown[][], widths: number[]) => {
    const sheet = utils.aoa_to_sheet(rows);
    sheet['!cols'] = widths.map(wch => ({ wch }));
    utils.book_append_sheet(book, sheet, title);
  };

  append(msg('月度汇总', 'Monthly'), [
    [month, ...names],
    ...data.months.map((m, i) => [m.month, ...metrics(m, i + 2, sourceName, false)])
  ], [14, 20, 20, 20, 16, 12, 20]);
  const groupSheet = msg('分组对比', 'Groups');
  append(groupSheet, [
    [month, msg('代号', 'Code'), group, ...names],
    ...data.products.map((p, i) => [p.month, 'P' + p.code, p.name, ...metrics(p, i + 2, sourceName, true)])
  ], [14, 10, 28, 20, 20, 20, 16, 12, 20]);
  append(sourceName, [
    [...sourceCols, month, group, msg('金额（分）', 'Amount in cents')],
    ...data.included.map(r => [...raw(r), r.month, r.name, r.cents])
  ], [26, 10, 22, 28, 22, 14, 28, 21]);
  append(msg('未计入', 'Excluded'), [
    [...sourceCols, msg('原因', 'Reason')],
    ...data.skipped.map(r => [...raw(r), issueLabel(r.reason, zh)])
  ], [26, 10, 22, 28, 22, 35]);

  const largest = data.declines[0];
  // 排序沿用预览的整数分结果，公式按原分组行取数。同一商品跨月不能只用商品代号定位。
  const groupRows = new Map(data.products.map((item, index) => [item, index + 2]));
  const ranking = data.declines.map(item => {
    const row = groupRows.get(item)!;
    const sheet = "'" + groupSheet + "'!";
    return [
      formula('-' + sheet + 'F' + row, -item.delta! / 100),
      item.name, item.month, 'P' + item.code,
      formula(sheet + 'E' + row, item.prior!.cents / 100),
      formula(sheet + 'D' + row, item.cents / 100), row
    ];
  });
  append(msg('报告说明', 'Notes'), [
    [msg('统计口径', 'Method'), msg('按自然月汇总，金额以整数分求和。图表展示最近 12 个有数据的月份。', 'Calendar months, summed in cents. Chart: last 12 observed months.')],
    [msg('字段', 'Columns'), [data.fields.date, data.fields.group, data.fields.amount].filter(Boolean).join(' / ')],
    [msg('环比', 'Change'), msg('只比较相邻自然月；上月金额不为正时不计算变化率。', 'Adjacent months only. No rate for a non-positive base.')],
    [msg('输入 / 计入 / 未计入', 'Input / Included / Excluded'), [data.input, data.included.length, data.skipped.length].join(' / ')],
    [msg('最大降额', 'Largest decrease'), largest ? largest.month + ' · P' + largest.code + ' · ' + (-largest.delta! / 100).toFixed(2)
      : msg('无可比降额', 'No comparable decrease')],
    [msg('分析说明（仅供核对）', 'Commentary for review'), explanation.trim()],
    ...(ranking.length ? [
      [],
      [msg('降额（生成时从大到小）', 'Drop (sorted on export)'), msg('商品 / 分组', 'Product / Group'),
        month, msg('代号', 'Code'), names[1], names[0], msg('分组对比行号', 'Groups row')],
      ...ranking
    ] : [])
  ], [30, 100, 14, 10, 20, 20, 18]);

  const bytes: ArrayBuffer = write(book, { type: 'array', bookType: 'xlsx', compression: true });
  return addMonthlyChart(bytes, data.months, zh);
}

import { Box, Button, Checkbox, FormControlLabel, Stack, Typography } from '@mui/material';
import type { Pair, Rules } from './reconcile';
import type { Meta } from './reconcile.worker';

export type Message = (cn: string, en: string) => string;
export const initialRules = (): Rules => ({ keys: [[-1, -1]], values: [], trimKeys: false, literal: false });
const sourceNames = ['A', 'B'] as const;

export function Mapping({ tables, rules, change, msg }: {
  tables: [Meta, Meta]; rules: Rules; change(rules: Rules): void; msg: Message;
}) {
  const all = [...rules.keys, ...rules.values];
  // 同名列只在用户点选后添加，并让已选字段（包括只选一侧的草稿）继续占用原列。
  const sameName: Pair[] = tables[0].headers.flatMap((name, a): Pair[] => {
    const b = tables[1].headers.indexOf(name);
    return b >= 0 && !all.some(pair => pair[0] === a || pair[1] === b) ? [[a, b]] : [];
  });
  const room = Math.min(tables[0].headers.length, tables[1].headers.length);

  function section(role: 'keys' | 'values') {
    const list = rules[role];
    const key = role === 'keys';
    const label = key ? msg('关联键', 'Matching key') : msg('核对字段', 'Comparison field');
    const update = (rows: Pair[]) => change({ ...rules, [role]: rows });
    return (
      <Stack spacing={1.25}>
        <Typography component="h3" fontWeight={600}>{label}</Typography>
        <Typography variant="body2" color="text.secondary">
          {key ? msg('选订单号等能唯一定位记录的列。复合键要求每一列都匹配。', 'Select columns that uniquely identify a record, such as an order ID. Every part of a composite key must match.')
            : msg('只核对这里选中的字段。两边表头不同也可以对应。', 'Only these fields are compared. Column names do not have to match.')}
        </Typography>
        {list.map((pair, row) => (
          <Box key={row} sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: '1fr', sm: 'minmax(0, 1fr) minmax(0, 1fr) auto' } }}>
            {sourceNames.map((source, side) => (
              <Box
                key={source}
                component="select"
                aria-label={`${label} ${row + 1} · ${source}`}
                value={pair[side]}
                onChange={(event) => {
                  const next: Pair = [...pair];
                  next[side] = Number(event.target.value);
                  update(list.map((value, i) => i === row ? next : value));
                }}
                sx={{ width: '100%', minWidth: 0, minHeight: 39, p: 1, border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'background.paper', color: 'text.primary', font: 'inherit' }}
              >
                <option value={-1}>{msg(`选表 ${source} 的列`, `Select a column in ${source}`)}</option>
                {tables[side].headers.map((header, column) => (
                  <option key={column} value={column} disabled={all.some(other => other !== pair && other[side] === column)}>
                    {source} · {header}
                  </option>
                ))}
              </Box>
            ))}
            <Button size="small" aria-label={msg(`移除${label} ${row + 1}`, `Remove ${label} ${row + 1}`)} disabled={key && list.length === 1}
              sx={{ justifySelf: { xs: 'start', sm: 'end' } }} onClick={() => update(list.filter((_, i) => i !== row))}>
              {msg('移除', 'Remove')}
            </Button>
          </Box>
        ))}
        <Stack direction="row" useFlexGap flexWrap="wrap" gap={1}>
          <Button variant="outlined" size="small" disabled={all.length >= room || (key && list.length >= 3)}
            onClick={() => update([...list, [-1, -1]])}>{key ? msg('添加关联键', 'Add key') : msg('添加核对字段', 'Add field')}</Button>
          {!key && <Button size="small" disabled={!sameName.length || all.length >= room || rules.keys.some(pair => pair.includes(-1))}
            onClick={() => update([...list, ...sameName.slice(0, room - all.length)])}>{msg('添加同名对照列', 'Add columns with the same name')}</Button>}
        </Stack>
      </Stack>
    );
  }

  return (
    <Stack spacing={2.25}>
      {section('keys')}
      {section('values')}
      <Box>
        <FormControlLabel control={<Checkbox checked={rules.trimKeys} onChange={(_, checked) => change({ ...rules, trimKeys: checked })} />}
          label={msg('关联键忽略首尾空白', 'Trim whitespace in keys')} />
        <FormControlLabel control={<Checkbox checked={rules.literal} onChange={(_, checked) => change({ ...rules, literal: checked })} />}
          label={msg('核对字段允许相同字面的数字和文本匹配', 'Compare number and text fields by identical literal')} />
        <Typography variant="body2" color="text.secondary">
          {msg('关联键 1 和文本「1」匹配，「001」仍是另一个键。公式和错误值归待复核；日期须数值和格式都一致。',
            'Numeric key 1 matches text “1”, but not “001”. Formulas and errors need review; date and time formats and serial values must both match.')}
        </Typography>
      </Box>
    </Stack>
  );
}

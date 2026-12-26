import { useEffect, useRef, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, FormControlLabel, Paper, Stack, Table, TableBody,
  TableCell, TableContainer, TableHead, TableRow, Typography
} from '@mui/material';
import { warnings } from '../../../../features/documents/references';
import { recordName, states, workbook } from './evidence';
import { resolveCell, type Decision, type Extraction } from './fields';
import EvidencePicker from './EvidencePicker';

const pageSize = 8;

/** 整批核对。表格只分页呈现，未决候选和读取疑点按全部文件检查。 */
export default function Review({ batch, zh }: { batch: Extraction; zh: boolean }) {
  const msg = (cn: string, en: string) => zh ? cn : en;
  const [decisions, setDecisions] = useState(new Map<string, Decision>());
  const [selected, setSelected] = useState<[number, number]>([0, 0]);
  const [acknowledged, setAcknowledged] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const { docs, fields, records } = batch;
  const notices = docs.map(doc => warnings(doc, zh));
  const pending: [number, number][] = [];
  let missing = 0;
  let skipped = 0;
  const rows = records.map((row, i) => row.cells.map((candidates, j) => {
    const cell = resolveCell(candidates, decisions.get(i + ':' + j));
    if (cell.state === 'pending') pending.push([i, j]);
    if (cell.state === 'missing') missing++;
    if (cell.state === 'skipped') skipped++;
    return cell;
  }));
  const needsAcknowledgement = missing > 0 || notices.some(notes => notes.length > 0);
  const [row, column] = selected;
  const active = records[row];
  const key = row + ':' + column;
  const offset = Math.floor(row / pageSize) * pageSize;
  const end = Math.min(offset + pageSize, rows.length);
  const filled = rows.length * fields.length - pending.length - missing - skipped;

  function choose(value: Decision | undefined) {
    const next = new Map(decisions);
    if (value) next.set(key, value);
    else next.delete(key);
    setDecisions(next);
    setAcknowledged(false);
    setError(false);
  }

  /** 异步导出只对应当前审核快照。编辑输入、移除文件或切页卸载后不触发旧下载。 */
  async function download() {
    if (saving || pending.length || (needsAcknowledgement && !acknowledged)) return;
    setSaving(true);
    setError(false);
    try {
      const bytes = await workbook(batch, decisions, zh);
      if (!alive.current) return;
      const url = URL.createObjectURL(new Blob([bytes], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      }));
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      const link = document.createElement('a');
      link.href = url;
      link.download = msg('文档提取结果.xlsx', 'document-fields.xlsx');
      link.click();
    } catch {
      if (alive.current) setError(true);
    } finally {
      if (alive.current) setSaving(false);
    }
  }

  return (
    <Paper variant="outlined" sx={{ p: { xs: 1.5, sm: 2.5 }, minWidth: 0 }}>
      <Stack spacing={2}>
        <Typography component="h2" variant="h6">{msg('逐项核对', 'Review extracted fields')}</Typography>
        {notices.map((list, i) => list.length ? (
          <Alert key={i} severity="warning" sx={{ overflowWrap: 'anywhere' }}>
            {i + 1}. {docs[i].name} · {list.join(' · ')}
          </Alert>
        ) : null)}
        <Typography role="status">
          {msg('结果行', 'Rows')} {rows.length} · {msg('已填', 'Filled')} {filled}
          {' · '}{msg('待核对', 'Review')} {pending.length} · {msg('未找到', 'Missing')} {missing}
          {' · '}{msg('明确留空', 'Skipped')} {skipped}
        </Typography>
        <Typography color="text.secondary" variant="body2">
          {msg('点击表格中的值查看原文。多个不同值或仅有相邻段落时，必须选择依据或明确留空。', 'Choose a cell to inspect its source. Confirm conflicting or uncertain candidates or leave them blank.')}
        </Typography>
        <TableContainer role="region" tabIndex={0} aria-label={msg('结果表格', 'Result table')} sx={{ maxHeight: 400 }}>
          <Table stickyHeader size="small" sx={{ '& th,& td': { minWidth: 135, maxWidth: 238, overflowWrap: 'anywhere' } }}>
            <TableHead>
              <TableRow>
                <TableCell>{msg('来源文件及范围', 'Source and scope')}</TableCell>
                {fields.map(field => <TableCell key={field.name}>{field.name}</TableCell>)}
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.slice(offset, end).map((cells, i) => {
                const index = offset + i;
                return <TableRow key={index}>
                  <TableCell component="th" scope="row">{recordName(batch, index, zh)}</TableCell>
                  {cells.map((cell, j) => {
                    const selected = row === index && column === j;
                    return <TableCell key={j} sx={{ p: 0.5 }}>
                      <Button size="small" fullWidth aria-pressed={selected}
                        aria-label={recordName(batch, index, zh) + ' · ' + fields[j].name}
                        onClick={() => setSelected([index, j])}
                        color={cell.state === 'pending' ? 'warning' : 'primary'}
                        sx={{ justifyContent: 'flex-start', alignItems: 'flex-start', textTransform: 'none',
                          bgcolor: selected ? 'action.selected' : undefined, flexDirection: 'column', textAlign: 'left' }}>
                        {cell.chosen && <Box sx={{ maxWidth: '100%', overflowWrap: 'anywhere', maxHeight: 85, overflowY: 'auto' }}>{cell.chosen.value}</Box>}
                        <Typography variant="caption">{states[cell.state][zh ? 0 : 1]}</Typography>
                      </Button>
                    </TableCell>;
                  })}
                </TableRow>;
              })}
            </TableBody>
          </Table>
        </TableContainer>
        <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
          {rows.length > pageSize && <>
            <Typography variant="body2">{offset + 1}–{end} / {rows.length}</Typography>
            <Button size="small" disabled={!offset} onClick={() => setSelected([offset - pageSize, column])}>{msg('上一页','Back')}</Button>
            <Button size="small" disabled={end >= rows.length} onClick={() => setSelected([end, column])}>{msg('下一页','Next')}</Button>
          </>}
          {!!pending.length && <Button color="warning" variant="outlined" onClick={() => setSelected(
            pending.find(([i, j]) => i > row || (i === row && j > column)) ?? pending[0]
          )}>{msg('定位待核对项', 'Next unresolved field')}</Button>}
        </Stack>
        <Box sx={{ borderLeft: 3, borderColor: 'primary.main', pl: 1.75 }}>
          <Typography fontWeight={600} sx={{ overflowWrap: 'anywhere' }}>
            {recordName(batch, row, zh)} · {fields[column].name} · {states[rows[row][column].state][zh ? 0 : 1]}
          </Typography>
          <EvidencePicker key={key} doc={docs[active.document]} page={active.page}
            candidates={active.cells[column]} current={rows[row][column].chosen} choose={choose} zh={zh} disabled={saving} />
        </Box>
        {needsAcknowledgement && <FormControlLabel control={
          <Checkbox checked={acknowledged} onChange={(_, checked) => setAcknowledged(checked)} disabled={saving} />
        } label={msg('已核对缺失或读取提示，保留空白和疑点一起导出', 'I reviewed the missing fields or reading warnings. Export with blanks and notes.')} />}
        <Button variant="contained" disabled={saving || pending.length > 0 || (needsAcknowledgement && !acknowledged)}
          onClick={download}>{msg('下载 Excel 表格与依据', 'Download Excel with evidence')}</Button>
        {error && <Alert severity="error">{msg('无法导出，请减少文件或重试。', 'Could not export. Try fewer files.')}</Alert>}
      </Stack>
    </Paper>
  );
}

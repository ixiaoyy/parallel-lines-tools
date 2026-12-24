import { useMemo, useState } from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, Paper, Stack, TextField, Typography } from '@mui/material';
import type { DocumentText } from '../../../../features/documents/source';
import { segmentsOf } from '../../../../features/documents/segments';
import { warnings } from '../../../../features/documents/references';
import { maxJobLength, requirements, report, mayMark, states, statusLabel, type Requirement, type Review, type Status } from './match';
import Evidence from './Evidence';

const initialReview: Review = { status:'unreviewed', sources:[] };

/** 来源文件或岗位内容改变即作废当前判断；只有用户标记的结论才进入核对稿。 */
export default function FitReview({ doc, zh }: { doc: DocumentText; zh: boolean }) {
  const msg = (cn: string, en: string) => zh ? cn : en;
  const segments = useMemo(() => segmentsOf(doc),[doc]);
  const readWarnings = warnings(doc,zh);
  const [job,setJob] = useState('');
  const [rows,setRows] = useState<Requirement[]>([]);
  const [index,setIndex] = useState(0);
  const [reviews,setReviews] = useState(new Map<number,Review>());
  const [ack,setAck] = useState(false);
  const [error,setError] = useState('');
  const active = rows[index];
  const result = active ? reviews.get(active.line) ?? initialReview : initialReview;
  const reviewed = rows.filter(row => !!reviews.get(row.line) && reviews.get(row.line)!.status !== 'unreviewed').length;
  const partial = reviewed !== rows.length || readWarnings.length > 0;

  function prepare() {
    const next = requirements(job);
    if (!next) {
      setError(msg('请按每行一条填写 1–40 条岗位要求，合计不超过 2 万字符。','Enter 1–40 requirements, one per line and at most 20,000 characters.'));
      return;
    }
    setRows(next);
    setIndex(0);
    setReviews(new Map());
    setAck(false);
    setError('');
  }

  function update(next: Review) {
    setReviews(current => new Map(current).set(active.line,next));
    setAck(false);
    setError('');
  }

  function download() {
    if (!reviewed || (partial && !ack)) return;
    try {
      const file = new Blob([report(doc,segments,rows,reviews,zh)], {type:'text/html;charset=utf-8'});
      const url = URL.createObjectURL(file);
      window.setTimeout(() => URL.revokeObjectURL(url),30000);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'resume-role-review.html';
      a.click();
      setError('');
    } catch { setError(msg('未能生成报告，请缩小范围后重试。','Report creation failed. Try a smaller selection.')); }
  }

  return (
    <Stack spacing={2}>
      {readWarnings.map(note => <Alert severity="warning" key={note}>{note}</Alert>)}
      <Paper variant="outlined" sx={{p:{xs:1.5,sm:2.5},minWidth:0}}>
        <Stack spacing={1.5}>
          <Typography component="h2" variant="h6">{msg('整理岗位要求','List the role requirements')}</Typography>
          <Typography variant="body2" color="text.secondary">
            {msg('每行粘贴一条要求。保留岗位原行号，词语查找不会判断年限、资质或录用概率。简历和岗位内容都不上传。',
              'Paste one requirement per line. Keep the original line numbers. Search cannot determine seniority, credentials or hiring chances. Nothing is uploaded.')}
          </Typography>
          <TextField label={msg('岗位要求','Role requirements')} placeholder={msg('例如：熟悉 Python 自动化\n能独立梳理客户需求','Example: Python automation\nGather client requirements')}
            fullWidth multiline minRows={4} maxRows={12} value={job}
            inputProps={{maxLength:maxJobLength+1}} onChange={event=>{
              setJob(event.target.value);
              setRows([]);setIndex(0);setReviews(new Map());setAck(false);setError('');
            }} />
          <Button variant="contained" disabled={!job.trim()||!!rows.length} onClick={prepare}>{msg('建立逐项核对表','Build checklist')}</Button>
          {error && !active && <Alert severity="error">{error}</Alert>}
        </Stack>
      </Paper>
      {active && <Paper variant="outlined" sx={{p:{xs:1.5,sm:2.5},minWidth:0}}>
        <Stack spacing={1.5}>
          <Typography component="h2" variant="h6">{msg('逐项核对','Review each requirement')}</Typography>
          <Typography role="status" variant="body2" color="text.secondary">
            {msg('已核对','Reviewed')} {reviewed} / {rows.length} · {msg('当前','Current')} {index+1} / {rows.length}
          </Typography>
          <Stack direction="row" gap={0.5} alignItems="center" flexWrap="wrap">
            <Button disabled={!index} onClick={()=>setIndex(index-1)}>{msg('上一条','Previous')}</Button>
            <Button disabled={index+1>=rows.length} onClick={()=>setIndex(index+1)}>{msg('下一条','Next')}</Button>
            <Button disabled={reviewed===rows.length} onClick={()=>{
              const unreviewed = (row: Requirement) => reviews.get(row.line)?.status === undefined || reviews.get(row.line)?.status === 'unreviewed';
              const following = rows.findIndex((row,i)=>i>index&&unreviewed(row));
              setIndex(following<0 ? rows.findIndex(unreviewed) : following);
            }}>{msg('下一条待核对','Next unreviewed')}</Button>
          </Stack>
          <Box sx={{p:1.5,bgcolor:'action.hover',borderRadius:1,overflowWrap:'anywhere'}}>
            <Typography variant="caption" color="text.secondary">{msg('岗位第 ','Role line ')}{active.line}{zh?' 行':''}</Typography>
            <Typography fontWeight={600}>{active.text}</Typography>
          </Box>
          <Evidence key={active.line} doc={doc} segments={segments} requirement={active.text} sources={result.sources}
            zh={zh} update={sources=>update({sources,status:'unreviewed'})} />
          <TextField size="small" select value={result.status} label={msg('自查结论','Your finding')} SelectProps={{native:true}}
            onChange={event=>update({...result,status:event.target.value as Status})}>
            {states.map(status=><option key={status} value={status} disabled={!mayMark(status,result.sources)}>
              {statusLabel(status,zh)}
            </option>)}
          </TextField>
          <Typography variant="body2" color="text.secondary">
            {result.status==='missing'
              ? msg('尚未体现只表示本次未找到依据。如果确有经历，可补充真实项目或成果，不要照着岗位要求编写。','No evidence in this review does not imply lack of ability. Add real experience only.')
              : msg('有原文支持或部分支持须先选择依据。请核对经历细节，不只看词语是否相同。','Finding full or partial support requires selected evidence. Read the experience, not just the keywords.')}
          </Typography>
        </Stack>
      </Paper>}
      {active && <Paper variant="outlined" sx={{p:2}}>
        <Stack spacing={1.25}>
          <Typography component="h2" variant="h6">{msg('另存自查报告','Save a self-check copy')}</Typography>
          <Typography variant="body2" color="text.secondary">
            {msg('报告保留岗位原句、核对状态和选中的简历原文。引用可能含个人信息，分享前请检查。原简历不会改写。',
              'The report includes the requirements, your findings and selected excerpts. Review personal information before sharing. Your resume is unchanged.')}
          </Typography>
          {partial && <FormControlLabel control={<Checkbox checked={ack} onChange={(_,value)=>setAck(value)} />}
            label={msg('确认保留待核对项或正文读取提示','Keep unreviewed items or reading warnings')} />}
          <Button variant="contained" disabled={!reviewed||(partial&&!ack)} onClick={download}>{msg('下载岗位自查报告','Download the role self-check')}</Button>
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </Paper>}
    </Stack>
  );
}

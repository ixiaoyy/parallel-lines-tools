import { useMemo, useState } from 'react';
import { Box, Button, Chip, Stack, TextField, Typography } from '@mui/material';
import type { DocumentText } from '../../../../features/documents/source';
import { location, type Segment } from '../../../../features/documents/segments';
import { locate, maxEvidence, suggest, terms } from './match';

const size = 4;

/** 只在简历正文查找，不使用联网、模型或身份属性来判断能力。 */
export default function Evidence({ doc, segments, requirement, sources, update, zh }: {
  doc: DocumentText; segments: Segment[]; requirement: string; sources: number[];
  update: (sources: number[]) => void; zh: boolean
}) {
  const msg = (cn: string, en: string) => zh ? cn : en;
  const [query, setQuery] = useState(() => suggest(requirement).join(', '));
  const [browse, setBrowse] = useState(false);
  const [start, setStart] = useState(0);
  const words = terms(query);
  const hits = useMemo(() => locate(segments, terms(query)), [segments, query]);
  const count = browse ? segments.length : hits.length;
  const end = Math.min(start + size, count);
  const shown = browse ? segments.slice(start,end).map((_,i) => ({index:start+i,hits:[] as string[]}))
    : hits.slice(start,end);

  return (
    <Stack spacing={1.5} minWidth={0}>
      <Typography variant="subtitle1" fontWeight={600}>{msg('查找并选择简历原文','Find and select source evidence')}</Typography>
      <TextField label={msg('查找词','Search terms')} size="small" fullWidth value={query}
        inputProps={{maxLength:650}} helperText={msg('用逗号分隔，最多 8 个词。词命中只是查找线索，不等于达到要求。','Up to 8 comma-separated terms. A text match does not prove a requirement.')}
        onChange={e => {setQuery(e.target.value);setBrowse(false);setStart(0);}} />
      <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
        <Button variant="outlined" onClick={() => {setBrowse(!browse);setStart(0);}}>
          {browse ? msg('返回查找结果','Back to matches') : msg('浏览原文','Browse source')}
        </Button>
        <Typography variant="body2">
          {browse ? msg('正文','Source') : msg('命中','Matches')} {count} · {msg('已选','Selected')} {sources.length}/{maxEvidence}
        </Typography>
      </Stack>
      {sources.map(id => (
        <Stack key={id} direction="row" gap={1} alignItems="flex-start" sx={{ bgcolor:'action.selected', p:1, borderRadius:1 }}>
          <Box sx={{flex:1,minWidth:0}}>
            <Typography variant="caption">{location(doc, segments[id], zh)}</Typography>
            <Box sx={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:100,overflow:'auto'}}>{segments[id].text}</Box>
          </Box>
          <Button size="small" aria-label={msg('移除依据 ','Remove evidence ') + (id+1)}
            onClick={() => update(sources.filter(value => id !== value))}>{msg('移除','Remove')}</Button>
        </Stack>
      ))}
      {!count && <Typography variant="body2" color="text.secondary">
        {words.length ? msg('没有词命中。可换同义词，或直接浏览原文。','No matches. Try synonyms or browse the source.')
          : msg('输入查找词，或浏览原文选择依据。','Enter search terms or browse for evidence.')}
      </Typography>}
      {shown.map(({index,hits:matched}) => (
        <Box key={index} sx={{p:1,borderTop:1,borderColor:'divider',overflowWrap:'anywhere'}}>
          <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
            <Typography variant="body2" fontWeight={600} sx={{flex:1}}>{location(doc,segments[index],zh)}</Typography>
            <Button size="small" variant="outlined" disabled={sources.includes(index)||sources.length>=maxEvidence}
              aria-label={msg('选为依据 ','Select evidence ') + (index+1)}
              onClick={() => update([...sources,index])}>{sources.includes(index)?msg('已选','Selected'):msg('选为依据','Use evidence')}</Button>
          </Stack>
          {matched.length > 0 && <Stack direction="row" gap={0.5} flexWrap="wrap">
            {matched.map(term => <Chip key={term} label={term} size="small"/>)}
          </Stack>}
          <Box sx={{whiteSpace:'pre-wrap',maxHeight:140,overflow:'auto',mt:0.5}}>{segments[index].text}</Box>
        </Box>
      ))}
      {count > size && <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
        <Typography variant="body2">{start+1}–{end} / {count}</Typography>
        <Button disabled={!start} onClick={() => setStart(start-size)}>{msg('上一页原文','Previous sources')}</Button>
        <Button disabled={end>=count} onClick={() => setStart(end)}>{msg('下一页原文','Next sources')}</Button>
      </Stack>}
    </Stack>
  );
}

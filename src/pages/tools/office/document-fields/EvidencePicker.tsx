import { useState } from 'react';
import { Box, Button, Divider, Stack, TextField, Typography } from '@mui/material';
import type { DocumentText } from '../../../../features/documents/source';
import { citation } from '../../../../features/documents/references';
import { excerpt, locationOf } from './evidence';
import type { Candidate, Decision } from './fields';

interface Props {
  doc: DocumentText;
  page?: number;
  candidates: Candidate[];
  current?: Candidate;
  zh: boolean;
  disabled: boolean;
  choose: (value: Decision | undefined) => void;
}

/** 只能从本行所属的文件或 PDF 页补选原文，不允许手填没有依据的结果。 */
export default function EvidencePicker({ doc, page, candidates, current, zh, disabled, choose }: Props) {
  const msg = (cn: string, en: string) => zh ? cn : en;
  const [search, setSearch] = useState('');
  const [start, setStart] = useState(0);
  const query = search.trim();
  const manual: Candidate[] = [];
  if (query) {
    doc.blocks.forEach((block, i) => {
      if ((!page || block.page === page) && block.text.includes(query)) {
        manual.push({ value: query, start: i, end: i, confidence: 'manual' });
      }
    });
  }
  // 切换字段再返回时，补选值仍须与原始候选一起展示，不能误报没有依据。
  const items = query ? manual : current?.confidence === 'manual' ? [current, ...candidates] : candidates;
  const end = Math.min(start + 5, items.length);

  return (
    <Stack spacing={1.25}>
      <Stack direction="row" gap={1} flexWrap="wrap">
        <Button size="small" disabled={disabled} onClick={() => choose('skip')}>
          {msg('此字段留空', 'Leave blank')}
        </Button>
        <Button size="small" disabled={disabled} onClick={() => { setSearch(''); setStart(0); choose(undefined); }}>
          {msg('恢复识别结果', 'Reset selection')}
        </Button>
      </Stack>
      <TextField size="small" fullWidth label={msg('从原文补选', 'Select from source')}
        helperText={msg('输入原文中的连续文字，核对位置后采用。清空此处可查看标签匹配结果。', 'Type an exact excerpt and choose its location. Clear to see the detected values.')}
        inputProps={{ maxLength: 32767 }} value={search} onChange={event => {
          setSearch(event.target.value);
          setStart(0);
        }} />
      {!query && !candidates.length && !current && (
        <details>
          <summary style={{ cursor: 'pointer' }}>{msg('查看此范围原文', 'Browse source text')}</summary>
          <SourceText doc={doc} page={page} zh={zh} />
        </details>
      )}
      {!items.length && (
        <Typography color="text.secondary" variant="body2">
          {query ? msg('本行范围内未找到这段原文。', 'No match in this source range.') :
            msg('没有标签匹配结果，可从原文补选或保留缺失标记。', 'No label match. Select an excerpt or keep this field missing.')}
        </Typography>
      )}
      {items.slice(start, end).map((item, index) => {
        const selected = item === current || (current?.confidence === 'manual' &&
          item.confidence === 'manual' && current.start === item.start && item.value === current.value);
        return (
          <Stack spacing={0.75} key={start + index}>
            <Divider />
            <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
              <Typography fontWeight={600} sx={{ overflowWrap: 'anywhere', flex: '1 1 160px' }}>
                {item.value}
              </Typography>
              <Button size="small" variant="outlined" disabled={disabled || selected}
                onClick={() => choose(item)}>
                {selected ? msg('已采用', 'Selected') : msg('采用此值', 'Use value')}
              </Button>
            </Stack>
            <Typography variant="body2" color="text.secondary">
              {locationOf(doc, item, zh)}
              {item.confidence === 'nearby' && msg(' · 来自下一段，请确认', ' · Next block; verify')}
              {item.confidence === 'loose' && msg(' · 匹配不确定，请确认', ' · Uncertain match; verify')}
            </Typography>
            <Box sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', bgcolor: 'action.hover', p: 1, borderRadius: 1 }}>
              {excerpt(doc, item)}
            </Box>
          </Stack>
        );
      })}
      {items.length > 5 && (
        <Stack direction="row" gap={1} alignItems="center">
          <Typography variant="body2">{start + 1}–{end} / {items.length}</Typography>
          <Button disabled={!start} onClick={() => setStart(start - 5)}>{msg('上一页', 'Previous')}</Button>
          <Button disabled={end >= items.length} onClick={() => setStart(end)}>{msg('下一页', 'Next')}</Button>
        </Stack>
      )}
    </Stack>
  );
}

/** 只在当前文件或页号内展示带位置的正文，便于把未识别的原文片段填入补选框。 */
function SourceText({ doc, page, zh }: Pick<Props, 'doc' | 'page' | 'zh'>) {
  const [start, setStart] = useState(0);
  const blocks = page ? doc.blocks.filter(block => block.page === page) : doc.blocks;
  const end = Math.min(blocks.length, start + 10);
  return (
    <Stack spacing={1} mt={1}>
      {!blocks.length && <Typography>{zh ? '本页没有可用文字。' : 'No text on this page.'}</Typography>}
      <Box sx={{ maxHeight: 260, overflowY: 'auto' }}>
        {blocks.slice(start, end).map((block, i) => (
          <Box key={i} mb={1}>
            <Typography variant="caption" color="text.secondary">{citation(doc, block, zh)}</Typography>
            <Box translate="no" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{block.text}</Box>
          </Box>
        ))}
      </Box>
      {blocks.length > 10 && <Stack direction="row" gap={1} alignItems="center">
        <Typography variant="caption">{start + 1}–{end} / {blocks.length}</Typography>
        <Button disabled={!start} onClick={() => setStart(start - 10)}>{zh ? '上一段' : 'Back'}</Button>
        <Button disabled={end >= blocks.length} onClick={() => setStart(end)}>{zh ? '下一段' : 'Next'}</Button>
      </Stack>}
    </Stack>
  );
}

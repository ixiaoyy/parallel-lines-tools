import { memo, useEffect, useState } from 'react';
import { Box, IconButton, InputAdornment, TextField, Typography } from '@mui/material';
import Bookmark from '@mui/icons-material/Bookmark';
import BookmarkBorder from '@mui/icons-material/BookmarkBorder';
import Search from '@mui/icons-material/Search';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import CatalogToolCard from 'components/CatalogToolCard';
import type { I18nNamespaces } from '../../i18n';
import { externalApps } from '@tools/externalApps';
import { filterTools, getToolsByCategory } from '@tools/index';
import { openTool } from '@tools/defineTool';
import { getBookmarkedToolPaths, toggleBookmarked } from '@utils/bookmark';

type Props = { kind: 'extension' | 'external' };
const ResourceCard = memo(CatalogToolCard);

// 按登记的实际入口分组；简历站是本站完整业务，不能和收录的第三方资源混排。
const resources = {
  extension: externalApps.filter(tool => tool.entryAction === 'extension-store'),
  external: externalApps.filter(tool => tool.path !== 'office/resume' &&
    (tool.entryAction === 'online' || tool.entryAction === 'download'))
};

/** 切换资源库重置本页筛选，语言、主题和原收藏路径仍由工具箱统一维护。 */
export default function Resources({ kind }: Props) {
  return <ResourceList key={kind} kind={kind} />;
}

/** 只加载本库条目引用的语言包，筛选不读历史人群偏好，也不额外请求全站目录。 */
function ResourceList({ kind }: Props) {
  const inventory = resources[kind];
  const namespaces = [...new Set(['translation', ...inventory.map(tool => tool.name.split(':')[0])])] as I18nNamespaces[];
  const { t, i18n } = useTranslation(namespaces);
  const navigate = useNavigate();
  const zh = (i18n.resolvedLanguage ?? i18n.language).startsWith('zh');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [bookmarks, setBookmarks] = useState(getBookmarkedToolPaths);
  const categories = getToolsByCategory([], t, inventory);
  const scoped = categories.find(item => item.type === category)?.tools ?? inventory;
  const results = filterTools(scoped, query, [], t);
  const label = kind === 'extension' ? t('catalog.formats.extension') : zh ? '第三方工具' : 'Third-party tools';

  useEffect(() => {
    // 外站在新标签打开，回到本页时同步其他页面对收藏的修改。
    const refresh = () => setBookmarks(getBookmarkedToolPaths());
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);

  return (
    <Box component="section" aria-label={label}>
      <Box sx={{
        display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr) minmax(116px, 36%)', sm: 'minmax(0, 1fr) 200px' },
        gap: { xs: 1, sm: 1.5 }, mb: 2,
        '& .MuiOutlinedInput-root': { minHeight: 44, fontSize: 14, bgcolor: 'background.paper', borderRadius: 2 }
      }}>
        <TextField
          type="search"
          size="small"
          value={query}
          placeholder={t('hero.search.placeholder')}
          inputProps={{ 'aria-label': t('hero.search.placeholder') }}
          InputProps={{
            startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment>,
            endAdornment: <Typography component="span" role="status" variant="body2" color="text.secondary"
              sx={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', '@media (max-width: 399px)': { display: 'none' } }}>
              {results.length}/{inventory.length}
            </Typography>
          }}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            // 仅唯一搜索结果支持回车直达，输入法确认候选字时不能打开外站。
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && query.trim() && results.length === 1)
              openTool(results[0], navigate);
          }}
        />
        <TextField
          select
          size="small"
          value={category}
          SelectProps={{ native: true }}
          inputProps={{ 'aria-label': t('catalog.browseByPurpose') }}
          onChange={event => setCategory(event.target.value)}
        >
          <option value="">{zh ? '全部用途' : 'All categories'}</option>
          {categories.map(item => <option key={item.type} value={item.type}>{item.rawTitle}</option>)}
        </TextField>
      </Box>
      {!results.length && (
        <Typography role="status" color="text.secondary" sx={{ textAlign: 'center', py: 5 }}>
          {t('hero.search.noResult')}
        </Typography>
      )}
      <Box component="ul" sx={{
        listStyle: 'none', m: 0, p: 0, display: 'grid', gap: { xs: 1.5, md: 2 },
        gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 330px), 1fr))',
        '& .MuiCard-root': { borderRadius: 2, borderColor: 'var(--home-pipe, #ccc7be)' },
        '& .MuiCardContent-root': { p: 2, '&:last-child': { pb: 2 } },
        '& .MuiCardContent-root > :first-child': { pr: 5, minHeight: 32 },
        '& .MuiCardContent-root > p': { mt: 1, fontSize: 14, lineHeight: 1.6 },
        '& :focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 }
      }}>
        {results.map(tool => {
          const saved = bookmarks.includes(tool.path);
          const action = t(saved ? 'toolHeader.unbookmark' : 'toolHeader.bookmark');
          return (
            <Box component="li" key={tool.path} sx={{ position: 'relative', minWidth: 0, overflowWrap: 'anywhere' }}>
              <ResourceCard tool={tool} />
              <IconButton
                title={action}
                aria-label={action + ' · ' + t(tool.name)}
                aria-pressed={saved}
                onClick={() => {
                  toggleBookmarked(tool.path);
                  setBookmarks(getBookmarkedToolPaths());
                }}
                sx={{ position: 'absolute', top: 9, right: 9, width: 44, height: 44, color: saved ? 'primary.main' : 'text.secondary' }}
              >
                {saved ? <Bookmark fontSize="small" /> : <BookmarkBorder fontSize="small" />}
              </IconButton>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}

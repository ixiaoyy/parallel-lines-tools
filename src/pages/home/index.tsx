import { Box, useTheme } from '@mui/material';
import { lazy, Suspense } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Search from '@mui/icons-material/Search';
import FileCenter from '../../features/file-center/FileCenter';
import Hero from 'components/Hero';
import Categories from './Categories';
import { Helmet } from 'react-helmet';
import { useTranslation } from 'react-i18next';

const Resources = lazy(() => import('./Resources'));

/** 文件始终留在当前任务里；导航只改视图，旧的形式筛选链接仍按原目录规则打开。 */
export default function Home() {
  const { t, i18n } = useTranslation();
  const zh = i18n.resolvedLanguage === 'zh';
  const theme = useTheme();
  const [params] = useSearchParams();
  const selected = params.get('view');
  const view = selected === 'extension' || selected === 'external' || selected === 'catalog'
    ? selected : ['online','extension','desktop'].includes(params.get('format') ?? '') ? 'catalog' : 'files';
  const labels = {
    files: zh ? '文件处理中心' : 'File center',
    extension: t('catalog.formats.extension'),
    external: zh ? '第三方工具' : 'Third-party tools',
    catalog: zh ? '搜索与收藏' : 'Search & saved',
  };
  function target(key: keyof typeof labels) {
    const query = new URLSearchParams(params);
    if (key !== 'catalog') query.delete('format');
    if (key === 'files') query.delete('view');
    else query.set('view', key);
    return { search: query.toString() };
  }

  return (
    <Box
      component="main"
      className={'home-shell ' + theme.palette.mode}
      sx={(theme) => ({
        '--home-rule': theme.palette.mode === 'dark' ? '#8a5d4e' : '#d69b86',
        '--home-paper-tag':
          theme.palette.mode === 'dark' ? '#4e4133' : '#efe3ca',
        '--home-ink': theme.palette.mode === 'dark' ? '#f3ece1' : '#23262b',
        '--home-ink-note':
          theme.palette.mode === 'dark' ? '#e8a38b' : '#a84a32',
        '--home-pipe':
          theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.22)' : '#c9c2b8',
        bgcolor:
          theme.palette.mode === 'dark' ? 'background.default' : '#fbf8f3',
        px: { xs: 2, sm: 4, md: 5 },
        pt: { xs: 0.75, md: 1 },
        pb: { xs: 3, md: 4.5 },
        minHeight: 'calc(100svh - 148px)'
      })}
    >
      <Helmet>
        <title>{t('hero.brand')}</title>
        <meta name="description" content={t('hero.description')} />
      </Helmet>
      <Box sx={{ width: '100%', maxWidth: 1120, mx: 'auto' }}>
        <Box component="nav" aria-label={t('hero.brand')} sx={{
          display: 'flex', gap: {xs:1.7,sm:3.5}, alignItems:'center', minHeight:52,
          mb:2, borderBottom:'1px solid', borderColor:'divider',
          '& a': {display:'inline-flex', alignItems:'center', gap:0.6, minHeight:49,
            textDecoration:'none', color:'text.secondary', fontWeight:500, fontSize:{xs:13,sm:15},
            borderBottom:'2px solid transparent', textAlign:'center'},
          '& a:hover, & a[aria-current]':{color:'primary.main'},
          '& a[aria-current]': {borderColor:'currentColor',fontWeight:650},
          '& a:last-child': {ml:'auto', flexShrink:0, minWidth:34, justifyContent:'center'},
        }}>
          {(['files', 'extension', 'external', 'catalog'] as const).map(key =>
            <Link key={key} to={target(key)} aria-label={labels[key]} aria-current={view === key ? 'page' : undefined}>
              {key === 'catalog' ? <><Search fontSize="small" /><Box component="span" sx={{display:{xs:'none',sm:'inline'}}}>{labels[key]}</Box></> : labels[key]}
            </Link>)}
        </Box>
        {view !== 'catalog' && <Box component="h1" sx={{position:'absolute',width:'1px',height:'1px',overflow:'hidden',clipPath:'inset(50%)'}}>{labels[view]}</Box>}
        <div hidden={view !== 'files'}><FileCenter /></div>
        {view === 'catalog' && <Hero><Categories /></Hero>}
        {(view === 'extension' || view === 'external') &&
          <Suspense fallback={null}><Resources kind={view} /></Suspense>}
      </Box>
    </Box>
  );
}

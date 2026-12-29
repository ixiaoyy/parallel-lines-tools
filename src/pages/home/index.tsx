import { Box, useTheme } from '@mui/material';
import { lazy, Suspense } from 'react';
import { useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet';
import { useTranslation } from 'react-i18next';
import { publicCenterUrl } from '../../features/file-center/paths';
import FileCenter from '../../features/file-center/FileCenter';
import { useHomeView } from './views';
import Discovery from './Discovery';
import './home.css';

const Resources = lazy(() => import('./Resources'));
const Hero = lazy(() => import('components/Hero'));
const Categories = lazy(() => import('./Categories'));

/** 文件中心与首页共享同一个实例，切去搜索或找资源不清空原件、对话和成品。 */
export default function Home() {
  const { t, i18n } = useTranslation();
  const { view, target } = useHomeView();
  const theme = useTheme();
  const zh = i18n.resolvedLanguage === 'zh';
  const navigate = useNavigate();
  const files = view === 'home' || view === 'files';
  const title =
    view === 'extension'
      ? t('catalog.formats.extension')
      : view === 'external'
        ? zh
          ? '第三方工具'
          : 'Third-party tools'
        : zh
          ? '文件处理中心'
          : 'File center';
  return (
    <Box
      component="main"
      className={'home-shell px-home ' + theme.palette.mode}
    >
      <Helmet>
        <title>{view==='files' ? title+' · '+t('hero.brand') : t('hero.brand')}</title>
        {view==='files' && <link rel="canonical" href={publicCenterUrl} />}
        <meta name="description" content={t('hero.description')} />
      </Helmet>
      {view !== 'catalog' && <h1 className="px-reader">{title}</h1>}
      <div hidden={!files}>
        <FileCenter onActivity={active => navigate(target(active ? 'files' : 'home'), { replace: true })} />
      </div>
      {view === 'home' && <Discovery />}
      {!files && (
        <div className="px-wrap px-directory">
          <Suspense fallback={null}>
            {view === 'catalog' ? (
              <Hero>
                <Categories />
              </Hero>
            ) : (
              <Resources
                kind={view === 'extension' ? 'extension' : 'external'}
              />
            )}
          </Suspense>
        </div>
      )}
    </Box>
  );
}

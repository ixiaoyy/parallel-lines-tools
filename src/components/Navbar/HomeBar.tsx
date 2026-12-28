import { useEffect, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTheme } from '@mui/material';
import SearchRounded from '@mui/icons-material/SearchRounded';
import BookmarkBorderRounded from '@mui/icons-material/BookmarkBorderRounded';
import { useTranslation } from 'react-i18next';
import { useHomeView } from '../../pages/home/views';
import { externalApps } from '../../tools/externalApps';
import './home-bar.css';

const resume = externalApps.find((item) => item.path === 'office/resume');

/** 首页导航只切换真实入口。简历沿用已发布开关；搜索和收藏共用原有目录的真实数据。 */
export default function HomeBar({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation();
  const zh = i18n.resolvedLanguage === 'zh';
  const theme = useTheme();
  const navigate = useNavigate();
  const { view, target } = useHomeView();
  const search = zh ? '搜索与收藏' : 'Search & saved';
  const labels = {
    home: zh ? '首页' : 'Home',
    files: zh ? '文件处理中心' : 'File center',
    extension: t('catalog.formats.extension'),
    external: zh ? '第三方工具' : 'Third-party tools'
  };
  useEffect(() => {
    // 快捷键只聚焦原目录的搜索框，不提交用户草稿。
    function shortcut(event: KeyboardEvent) {
      if (
        (!event.ctrlKey && !event.metaKey) ||
        event.key.toLowerCase() !== 'k' ||
        event.isComposing ||
        event.altKey ||
        event.defaultPrevented
      )
        return;
      event.preventDefault();
      if (view !== 'catalog' || window.location.hash === '#bookmarks') navigate(target('catalog'));
      else
        document
          .querySelector<HTMLInputElement>('main input[role="combobox"]')
          ?.focus();
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [navigate, target, view]);
  return (
    <header className={'px-bar ' + theme.palette.mode}>
      <div className="px-bar-inner">
        <Link to={target('home')} className="px-brand">
          <img alt="" width="41" height="41" src="/pingx-icon-180.png" />
          {t('hero.brand')}
        </Link>
        <nav aria-label={t('hero.brand')}>
          {(['home', 'files', 'extension', 'external'] as const).map((key) => (
            <Link
              key={key}
              to={target(key)}
              aria-current={view === key ? 'page' : undefined}
            >
              {labels[key]}
            </Link>
          ))}
          {resume?.externalUrl && (
            <a
              href={resume.externalUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {zh ? '简历中心' : 'Résumés'}
            </a>
          )}
        </nav>
        <div className="px-utilities">
          <Link
            to={target('catalog')}
            aria-label={search}
            title={search}
            className="px-search"
          >
            <SearchRounded />
            <span>{zh ? '搜索工具' : 'Search'}</span>
            <kbd>Ctrl K</kbd>
          </Link>
          <Link
            title={zh ? '我的收藏' : 'Saved tools'}
            aria-label={zh ? '我的收藏' : 'Saved tools'}
            to={target('catalog', true)}
            className="px-bookmarks"
          >
            <BookmarkBorderRounded />
          </Link>
          {children}
        </div>
      </div>
    </header>
  );
}

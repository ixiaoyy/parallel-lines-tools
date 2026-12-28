import { useSearchParams } from 'react-router-dom';

export type HomeView = 'home' | 'files' | 'extension' | 'external' | 'catalog';

/** 首页各区共用浏览器历史；旧 format 参数仍交给目录，不改用户保留的其他查询参数。 */
export function useHomeView() {
  const [params] = useSearchParams();
  const selected = params.get('view');
  const view: HomeView =
    selected === 'extension' ||
    selected === 'external' ||
    selected === 'catalog' ||
    selected === 'files'
      ? selected
      : ['online', 'extension', 'desktop'].includes(params.get('format') ?? '')
        ? 'catalog'
        : 'home';
  const target = (key: HomeView, saved = false) => {
    const query = new URLSearchParams(params);
    if (key !== 'catalog' || saved) query.delete('format');
    if (key === 'home') query.delete('view');
    else query.set('view', key);
    return { pathname: '/', search: query.toString(), hash: saved ? '#bookmarks' : '' };
  };
  return { view, target };
}

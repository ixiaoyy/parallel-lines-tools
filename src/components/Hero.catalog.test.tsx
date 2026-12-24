import { afterEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material';
import { lightTheme } from '../config/muiConfig';
import Hero from './Hero';
import {
  getRecentTools,
  pickWorkbenchTools,
  untilWorkbenchDayChanges,
  workbenchDay
} from '../tools/homeDiscovery';
import * as inventory from '../tools';
import Categories from '../pages/home/Categories';
import { UserTypeFilterProvider } from '../providers/UserTypeFilterProvider';

const { catalogTools, filterToolsByFormat, getToolsByCategory } = inventory;

const translations = vi.hoisted(() => ({
  t: (key: string, options?: { count?: number }) =>
    options?.count === undefined ? key : key + ' ' + options.count,
  i18n: {
    resolvedLanguage: 'zh',
    loadNamespaces: (_names: unknown, callback: (errors?: unknown) => void) =>
      callback()
  }
}));
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => translations
}));
vi.mock('@iconify/react', () => ({ Icon: () => null }));

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

it('shows a counted category index and reveals the new groups on demand', () => {
  render(
    <ThemeProvider theme={lightTheme}>
      <MemoryRouter>
        <Hero>
          <Categories />
        </Hero>
      </MemoryRouter>
    </ThemeProvider>
  );
  const index = within(
    screen.getByRole('navigation', { name: 'hero.categoriesTitle' })
  );
  const categoryCount = getToolsByCategory(
    [],
    translations.t as Parameters<typeof getToolsByCategory>[1]
  ).length;
  expect(index.getAllByRole('link')).toHaveLength(6);
  expect(
    index.queryByRole('link', { name: /^translation:categories.security.title/ })
  ).not.toBeInTheDocument();
  fireEvent.click(
    screen.getByRole('button', {
      name: 'catalog.viewAllCategories ' + categoryCount
    })
  );
  expect(index.getAllByRole('link')).toHaveLength(categoryCount);
  expect(screen.queryByText('userTypes.developers')).not.toBeInTheDocument();
  expect(screen.queryByText('userTypes.generalUsers')).not.toBeInTheDocument();
  const link = index.getByRole('link', {
    name: /^translation:categories.security.title \d+$/
  });
  expect(link).toHaveAttribute('href', '/categories/security');

  const collapse = screen.getByRole('button', {
    name: 'catalog.collapseCategories'
  });
  expect(collapse).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(collapse);
  expect(index.getAllByRole('link')).toHaveLength(6);
});

it('searches all audiences despite a saved preference but still obeys format', async () => {
  const saved = '["developers"]';
  localStorage.setItem('selectedUserTypes', saved);
  render(
    <ThemeProvider theme={lightTheme}>
      <MemoryRouter>
        <UserTypeFilterProvider>
          <Hero />
        </UserTypeFilterProvider>
      </MemoryRouter>
    </ThemeProvider>
  );
  const search = screen.getByRole('combobox', {
    name: 'translation:hero.search.placeholder'
  });
  fireEvent.change(search, { target: { value: 'LibreOffice' } });
  const option = { name: /translation:externalApps.libreoffice.title/ };
  expect(await screen.findByRole('option', option)).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: 'catalog.formats.online' }));
  expect(screen.queryByRole('option', option)).not.toBeInTheDocument();
  expect(localStorage.getItem('selectedUserTypes')).toBe(saved);
});

it('expands only the selected installation format and can return to its six featured entries', () => {
  render(
    <ThemeProvider theme={lightTheme}>
      <MemoryRouter initialEntries={['/?format=extension']}>
        <Hero>
          <Categories />
        </Hero>
      </MemoryRouter>
    </ThemeProvider>
  );
  const extensionCount = filterToolsByFormat(catalogTools, 'extension').length;
  const lastExtension = 'translation:externalApps.vimium.title';
  expect(screen.queryByRole('link', { name: lastExtension })).toBeNull();
  fireEvent.click(
    screen.getByRole('button', {
      name: 'catalog.viewAllEntries ' + extensionCount
    })
  );
  expect(screen.getByRole('link', { name: lastExtension })).toBeVisible();
  expect(
    screen.queryByRole('link', {
      name: 'translation:externalApps.libreoffice.title'
    })
  ).not.toBeInTheDocument();
  const groups = within(
    screen.getByRole('navigation', { name: 'hero.categoriesTitle' })
  );
  expect(
    groups.getByRole('link', { name: /^translation:categories.security.title/ })
  ).toHaveAttribute('href', '/categories/security?format=extension');
  fireEvent.click(screen.getByRole('button', { name: 'catalog.showFeatured' }));
  expect(screen.queryByRole('link', { name: lastExtension })).toBeNull();
});

it('can browse all desktop apps even when the current format has no bookmarks', async () => {
  const saved = 'number/sum,office/singlefile';
  localStorage.setItem('bookmarkedTools', saved);
  render(
    <ThemeProvider theme={lightTheme}>
      <MemoryRouter initialEntries={['/?format=desktop']}>
        <Hero />
      </MemoryRouter>
    </ThemeProvider>
  );
  expect(await screen.findByText('catalog.noMatchingBookmarks')).toBeVisible();
  fireEvent.click(
    screen.getByRole('button', {
      name:
        'catalog.viewAllEntries ' +
        filterToolsByFormat(catalogTools, 'desktop').length
    })
  );
  expect(
    screen.getByRole('link', { name: 'translation:externalApps.wiztree.title' })
  ).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'catalog.showBookmarks' }));
  expect(screen.getByText('catalog.noMatchingBookmarks')).toBeVisible();
  expect(localStorage.getItem('bookmarkedTools')).toBe(saved);
});

it('still renders bookmarked legacy tools even though ordinary catalog search excludes them', async () => {
  localStorage.setItem('bookmarkedTools', 'number/sum,number/generate');
  render(
    <ThemeProvider theme={lightTheme}>
      <MemoryRouter>
        <Hero />
      </MemoryRouter>
    </ThemeProvider>
  );
  expect(
    (
      await screen.findByRole('link', { name: 'number:sum.title' })
    ).getAttribute('href')
  ).toBe('/number/sum');
  expect(
    (
      await screen.findByRole('link', { name: 'number:generate.title' })
    ).getAttribute('href')
  ).toBe('/number/generate');
  expect(localStorage.getItem('bookmarkedTools')).toBe(
    'number/sum,number/generate'
  );
  expect(
    screen.queryByRole('region', { name: 'hero.workbench.label' })
  ).not.toBeInTheDocument();
});

it('keeps the same shortlist for a Beijing date and changes it at midnight', () => {
  const before = Date.parse('2026-11-26T15:59:59Z');
  const after = before + 1000;
  const paths = (now: number) =>
    pickWorkbenchTools(catalogTools, workbenchDay(now)).map(
      (tool) => tool.path
    );
  expect(untilWorkbenchDayChanges(before)).toBe(1000);
  expect(paths(before)).toEqual(paths(before - 60_000));
  expect(new Set(paths(before)).size).toBe(2);
  expect(paths(after)).not.toEqual(paths(before));
  expect(pickWorkbenchTools([], workbenchDay(before))).toEqual([]);
  const one = catalogTools.find(({ path }) => path === 'image-generic/photopea')!;
  expect(pickWorkbenchTools([one], workbenchDay(before))).toEqual([one]);
});

it('lists at most three tools in descending order of addition, including on the same day', () => {
  const [undated, ...entries] = catalogTools.slice(0, 5);
  const dates = [
    '2026-12-02T16:01:11+08:00',
    '2026-12-09T16:00:00+08:00',
    '2026-12-01T00:00:00Z',
    '2026-12-02T08:31:53Z'
  ];
  const dated = entries.map((tool, index) => ({
    ...tool,
    addedAt: dates[index]
  }));
  expect(getRecentTools([{ ...undated, addedAt: undefined }, ...dated])).toEqual([
    dated[1],
    dated[3],
    dated[0]
  ]);
});

it('shows the latest three online tools without hiding earlier tools from search', async () => {
  render(
    <ThemeProvider theme={lightTheme}>
      <MemoryRouter initialEntries={['/?format=online']}>
        <Hero />
      </MemoryRouter>
    </ThemeProvider>
  );
  const row = within(screen.getByRole('region', { name: 'hero.newTools' }));
  const links = row.getAllByRole('link');
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    '/office/document-compare',
    '/json/extract-fields',
    'https://www.amap.com/'
  ]);
  // 本轮新增工具使用站内路由，外链仍须在新标签页隔离打开。
  for (const link of links.slice(0, 2)) expect(link).not.toHaveAttribute('target', '_blank');
  for (const link of links.slice(2)) {
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  }
  fireEvent.change(screen.getByRole('combobox'), {
    target: { value: '游戏制作' }
  });
  for (const key of ['piskel', 'beepbox', 'bitsy', 'jsfxr']) {
    expect(
      await screen.findByRole('option', {
        name: new RegExp('translation:externalApps\\.' + key + '\\.title')
      })
    ).toBeVisible();
  }
});

it('shows the latest tools between samples and creative tools, scoped to the current format', () => {
  // 用 12 月 12 日之前的目录验证内外链混排，保留站内跳转和按形式筛选的回归覆盖。
  vi.spyOn(inventory, 'catalogTools', 'get').mockReturnValue(
    catalogTools.filter(({ addedAt }) => !addedAt || addedAt < '2026-12-12')
  );
  render(
    <ThemeProvider theme={lightTheme}>
      <MemoryRouter>
        <Hero />
      </MemoryRouter>
    </ThemeProvider>
  );
  const row = { name: 'hero.newTools' };
  expect(screen.getAllByRole('region')).toEqual([
    screen.getByRole('region', { name: 'hero.workbench.label' }),
    screen.getByRole('region', row),
    screen.getByRole('region', { name: 'hero.workbench.creative' })
  ]);
  const recentLinks = () =>
    within(screen.getByRole('region', row)).getAllByRole('link');
  const avatar = 'translation:avatarStudio.title';
  const timeZone = 'time:timeZoneConverter.title';
  const ccSwitch = 'translation:externalApps.ccSwitch.title';
  const titles = () => recentLinks().map((link) => link.textContent);
  expect(titles()).toEqual([avatar, timeZone, ccSwitch]);
  expect(recentLinks()[0]).toHaveAttribute('href', '/ai-creative/avatar-studio');
  expect(recentLinks()[1]).toHaveAttribute('href', '/time/time-zone-converter');
  expect(recentLinks()[2]).toHaveAttribute('target', '_blank');
  expect(recentLinks()[2]).toHaveAttribute('rel', 'noopener noreferrer');
  const creative = within(
    screen.getByRole('region', { name: 'hero.workbench.creative' })
  );
  expect(
    creative.getByRole('link', { name: 'translation:externalApps.jimeng.title' })
  ).toHaveAttribute('href', 'https://jimeng.jianying.com/ai-tool/tools');

  fireEvent.click(screen.getByRole('button', { name: 'catalog.formats.online' }));
  const newestOtherOnline = catalogTools.some(
    ({ path }) => path === 'office/resume'
  )
    ? 'translation:externalApps.resume.title'
    : 'translation:excelMerge.title';
  expect(titles()).toEqual([avatar, timeZone, newestOtherOnline]);
  fireEvent.click(
    screen.getByRole('button', { name: 'catalog.formats.desktop' })
  );
  expect(titles()).toEqual([ccSwitch]);
  fireEvent.click(
    screen.getByRole('button', { name: 'catalog.formats.extension' })
  );
  expect(screen.queryByRole('region', row)).not.toBeInTheDocument();
});

it('lets users switch the first display between two tools without navigating', () => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-26T09:00:00Z'));
  render(
    <ThemeProvider theme={lightTheme}>
      <MemoryRouter>
        <Hero />
      </MemoryRouter>
    </ThemeProvider>
  );
  const preview = within(
    screen.getByRole('region', { name: 'hero.workbench.label' })
  );
  const modelTab = preview.getByRole('button', {
    name: 'translation:externalApps.hunyuan3d.title'
  });
  const beadTab = preview.getByRole('button', {
    name: 'hero.workbench.bead.tab'
  });
  expect(beadTab).toHaveAttribute('aria-pressed', 'true');
  const beadLink = preview.getByRole('link', {
    name: 'hero.workbench.bead.action'
  });
  expect(beadLink).toHaveAttribute(
    'href',
    'https://pingxingxian.space/tools/bead-pattern'
  );
  expect(beadLink).toHaveAttribute('target', '_blank');
  fireEvent.click(modelTab);
  expect(modelTab).toHaveAttribute('aria-pressed', 'true');
  expect(
    preview.getByRole('link', { name: 'hero.workbench.model.action' })
  ).toHaveAttribute('href', 'https://3d.hunyuan.tencent.com/');
  expect(beadLink).not.toBeInTheDocument();
});

it('omits home discovery sections when viewing a category', () => {
  render(
    <ThemeProvider theme={lightTheme}>
      <MemoryRouter>
        <Hero showShortcuts={false} />
      </MemoryRouter>
    </ThemeProvider>
  );
  expect(
    screen.queryByRole('region', { name: 'hero.workbench.label' })
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('region', { name: 'hero.workbench.creative' })
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('region', { name: 'hero.newTools' })
  ).not.toBeInTheDocument();
});

import { Navigate, RouteObject } from 'react-router-dom';
import { lazy } from 'react';
import { LegacyCompressionEntry, LegacyPdfEntry, LegacySheetEntry, LegacyTranslationEntry } from '../features/file-center/entries';
import { centerHref, legacyCheck, legacyDocuments, legacyCompression, legacyMerge, legacySheet, legacySplit, legacyTranslation } from '../features/file-center/paths';

const Home = lazy(() => import('../pages/home'));
const ToolsByCategory = lazy(() => import('../pages/tools-by-category'));
const DeferredTools = lazy(() => import('../pages/deferred-tools'));
const ExcelFormulasPage = lazy(() => import('../pages/tools/office/excel-formulas'));
const BeadPatternPage = lazy(() => import('../pages/tools/image/bead-pattern'));
import deferred from './deferred-tools.json';

const routes: RouteObject[] = [
  { path: '/' + legacyCompression, element: <LegacyCompressionEntry /> },
  { path: '/' + legacySheet, element: <LegacySheetEntry /> },
  { path: '/' + legacyMerge, element: <LegacyPdfEntry merge /> },
  { path: '/' + legacySplit, element: <LegacyPdfEntry /> },
  { path: '/' + legacyTranslation, element: <LegacyTranslationEntry /> },
  // 旧核对地址没有可执行配置；只填意图，不从 URL 接收列名或文件。
  { path: '/' + legacyDocuments, element: <Navigate replace to={centerHref} state={{ documents: true }} /> },
  { path: '/' + legacyCheck, element: <Navigate replace to={centerHref} state={{ compare: true }} /> },
  { path: '/deferred-tools', element: <DeferredTools /> },
  // 主站迁移工具的新入口路由（目录卡片仍保留旧外链，验收通过后再统一切换）。
  { path: '/office/excel-formulas', element: <ExcelFormulasPage /> },
  { path: '/image-generic/bead-pattern', element: <BeadPatternPage /> },
  // 保留延期工具的既有路径，但只显示原因，避免误触发未核清的引擎。
  ...deferred.map((tool) => ({
    path: `/${tool.path}`,
    element: <DeferredTools />
  })),
  {
    path: '/',
    element: <Home />
  },
  {
    path: '/categories/:categoryName',
    element: <ToolsByCategory />
  },
  {
    path: '*',
    element: <Navigate to="/" replace />
  }
];

export default routes;

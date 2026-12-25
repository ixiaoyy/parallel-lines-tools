import { defineTool } from '@tools/defineTool';
import { lazy } from 'react';

export const sheetReconcileTool = defineTool('office', {
  i18n: {
    name: 'translation:sheetReconcile.title',
    shortDescription: 'translation:sheetReconcile.shortDescription',
    description: 'translation:sheetReconcile.description',
    userTypes: ['generalUsers']
  },
  path: 'sheet-reconcile',
  addedAt: '2026-12-25T00:00:00+08:00',
  icon: 'fluent:document-landscape-data-24-filled',
  keywords: ['数据核对', '两表比对', '对账', 'Excel', 'CSV', 'compare spreadsheet', 'reconcile'],
  component: lazy(() => import('./index'))
});

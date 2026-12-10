import { defineTool } from '@tools/defineTool';
import { lazy } from 'react';

export const excelMergeTool = defineTool('office', {
  i18n: {
    name: 'translation:excelMerge.title',
    shortDescription: 'translation:excelMerge.shortDescription',
    description: 'translation:excelMerge.description',
    userTypes: ['generalUsers']
  },
  path: 'excel-merge',
  addedAt: '2026-12-02T16:01:11+08:00',
  pageActions: {
    useTargetId: 'excel-merge-upload',
    pinHref: 'https://pingxingxian.space/?pin-tool=excel-merge'
  },
  icon: 'fluent:document-landscape-data-24-filled',
  keywords: [
    'Excel',
    'xlsx',
    'Excel合并',
    '多表合并',
    '按表头合并',
    '批量合并表格',
    'combine spreadsheets',
    'merge xlsx'
  ],
  component: lazy(() => import('./index'))
});

import { lazy } from 'react';
import { defineTool } from '@tools/defineTool';

export const documentCompare = defineTool('office', {
  path: 'document-compare',
  alternativeCategories: ['pdf', 'string'],
  addedAt: '2026-12-24T17:56:00+08:00',
  icon: 'ic:twotone-difference',
  keywords: ['文档对比', '合同比对', '比较 Word', 'PDF 对比', 'DOCX', '条款变化', '版本差异', 'document diff'],
  component: lazy(() => import('./index')),
  i18n: {
    name: 'translation:documentCompare.title',
    description: 'translation:documentCompare.description',
    shortDescription: 'translation:documentCompare.shortDescription',
    userTypes: ['generalUsers', 'developers']
  }
});

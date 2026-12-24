import { lazy } from 'react';
import { defineTool } from '@tools/defineTool';

export const documentFields = defineTool('office', {
  path: 'document-fields',
  alternativeCategories: ['pdf'],
  addedAt: '2026-12-24T18:12:00+08:00',
  icon: 'fluent:document-landscape-data-24-filled',
  keywords: ['文档提取', '发票汇总', '合同台账', 'PDF 提取字段', 'Word 转表格', '发票转 Excel', 'extract document fields'],
  component: lazy(() => import('./index')),
  i18n: {
    name: 'translation:documentFields.title',
    description: 'translation:documentFields.description',
    shortDescription: 'translation:documentFields.shortDescription',
    userTypes: ['generalUsers', 'developers']
  }
});

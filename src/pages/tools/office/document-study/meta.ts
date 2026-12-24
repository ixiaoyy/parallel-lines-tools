import { lazy } from 'react';
import { defineTool } from '@tools/defineTool';

export const documentStudy = defineTool('office', {
  path: 'document-study',
  alternativeCategories: ['pdf'],
  addedAt: '2026-12-24T18:38:00+08:00',
  icon: 'fluent:document-landscape-data-24-filled',
  keywords: ['文档总结', 'PDF 摘要', '学习提纲', '长文档总结', 'document summary', 'study outline'],
  component: lazy(() => import('./index')),
  i18n: {
    name: 'translation:documentStudy.title',
    description: 'translation:documentStudy.description',
    shortDescription: 'translation:documentStudy.shortDescription'
  }
});

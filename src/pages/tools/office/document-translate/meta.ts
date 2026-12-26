import { lazy } from 'react';
import { defineTool } from '@tools/defineTool';

export const documentTranslate = defineTool('office', {
  path: 'document-translate',
  alternativeCategories: ['pdf'],
  addedAt: '2026-12-24T18:27:00+08:00',
  icon: 'fluent:document-landscape-data-24-filled',
  keywords: ['文档翻译', '双语排版', 'PDF 翻译', 'Word 翻译', 'translate documents', 'bilingual DOCX'],
  component: lazy(() => import('./index')),
  i18n: {
    name: 'translation:documentTranslate.title',
    description: 'translation:documentTranslate.description',
    shortDescription: 'translation:documentTranslate.shortDescription'
  }
});

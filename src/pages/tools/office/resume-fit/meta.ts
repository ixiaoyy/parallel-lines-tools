import { lazy } from 'react';
import { defineTool } from '@tools/defineTool';

export const resumeFit = defineTool('office', {
  path: 'resume-fit',
  addedAt: '2026-12-24T18:50:00+08:00',
  icon: 'fluent:document-landscape-data-24-filled',
  keywords: ['简历岗位匹配', '简历自查', '岗位要求', 'resume fit', 'job requirements'],
  component: lazy(() => import('./index')),
  i18n: {
    name: 'translation:resumeFit.title',
    description: 'translation:resumeFit.description',
    shortDescription: 'translation:resumeFit.shortDescription'
  }
});

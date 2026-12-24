import { lazy } from 'react';
import { defineTool } from '@tools/defineTool';

export const tool = defineTool('json', {
  path: 'extract-fields',
  alternativeCategories: ['string'],
  addedAt: '2026-12-24T17:16:00+08:00',
  icon: 'material-symbols:code',
  keywords: ['提取订单号', '字段提取', '文本提取', 'JSON Lines', 'JSONL', 'extract fields', 'orderId'],
  component: lazy(() => import('./index')),
  i18n: {
    name: 'json:extractFields.title',
    description: 'json:extractFields.description',
    shortDescription: 'json:extractFields.shortDescription',
    userTypes: ['generalUsers', 'developers']
  }
});

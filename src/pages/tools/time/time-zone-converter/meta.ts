import { defineTool } from '@tools/defineTool';
import { lazy } from 'react';

export const tool = defineTool('time', {
  path: 'time-zone-converter',
  addedAt: '2026-12-08T16:30:18+08:00',
  // 随目录提供地球图标，首页与分类页无需在线加载图标。
  icon: {
    width: 24,
    height: 24,
    body:
      '<g fill="none" stroke="currentColor" stroke-width="1.8">' +
      '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/>' +
      '<path d="M3 12h18"/></g>'
  },
  keywords: [
    'time zone converter',
    'timezone converter',
    'world clock',
    'time difference',
    '时区换算',
    '时区转换',
    '世界时钟',
    '时差查询',
    '跨时区',
    '城市时间'
  ],
  component: lazy(() => import('./index')),
  i18n: {
    name: 'time:timeZoneConverter.title',
    description: 'time:timeZoneConverter.description',
    shortDescription: 'time:timeZoneConverter.shortDescription',
    userTypes: ['generalUsers']
  }
});

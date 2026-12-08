import { defineTool } from '@tools/defineTool';
import { lazy } from 'react';

export const tool = defineTool('time', {
  path: 'time-zone-converter',
  icon: 'material-symbols:public',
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

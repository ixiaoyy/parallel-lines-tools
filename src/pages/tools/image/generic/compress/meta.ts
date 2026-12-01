import { defineTool } from '@tools/defineTool';
import { lazy } from 'react';

export const tool = defineTool('image-generic', {
  i18n: {
    name: 'image:compress.title',
    description: 'image:compress.description',
    shortDescription: 'image:compress.shortDescription',
    userTypes: ['generalUsers']
  },

  path: 'compress',
  icon: 'material-symbols-light:compress-rounded',

  keywords: ['image', 'compress', 'reduce', 'quality', '压缩图片', '压图', '照片压缩'],
  component: lazy(() => import('./index'))
});

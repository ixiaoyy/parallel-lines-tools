import { lazy } from 'react';
import { defineTool } from '@tools/defineTool';

export const tool = defineTool('image-generic', {
  path: 'product-photos',
  icon: 'mdi:image-multiple-outline',
  keywords: ['商品图整理', '商品图片', '电商主图', '批量编号', 'product photos', 'product listing', 'batch rename'],
  component: lazy(() => import('./index')),
  i18n: {
    name: 'image:productPhotos.title',
    description: 'image:productPhotos.description',
    shortDescription: 'image:productPhotos.shortDescription',
    userTypes: ['generalUsers']
  }
});

import { lazy } from 'react';
import type { DefinedTool } from '../../tools/defineTool';

const AvatarStudio = lazy(() => import('./AvatarStudio'));

export const avatarStudioTool: DefinedTool = {
  type: 'ai-creative',
  alternativeCategories: ['design'],
  path: 'ai-creative/avatar-studio',
  addedAt: '2026-12-10T10:02:37+08:00',
  name: 'translation:avatarStudio.title',
  description: 'translation:avatarStudio.description',
  shortDescription: 'translation:avatarStudio.shortDescription',
  icon: 'ph:compass-tool-thin',
  keywords: ['数字人', '动态立绘', '捏脸', '滑杆', '虚拟形象', 'avatar', 'VTuber', 'Iki', 'Live2D'],
  userTypes: ['generalUsers'],
  component: () => <AvatarStudio />
};

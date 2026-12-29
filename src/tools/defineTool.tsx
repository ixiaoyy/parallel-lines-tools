import ToolLayout from '../components/ToolLayout';
import { getToolHref } from './toolCatalog';
import React, { JSXElementConstructor, LazyExoticComponent } from 'react';
import { IconifyIcon } from '@iconify/react';
import { FullI18nKey, validNamespaces, type I18nNamespaces } from '../i18n';
import { useTranslation } from 'react-i18next';

export type UserType = 'generalUsers' | 'developers';

export type ToolFormat = 'online' | 'desktop' | 'extension';
export type ToolPlatform =
  | 'windows'
  | 'macos'
  | 'linux'
  | 'chrome'
  | 'edge'
  | 'firefox'
  | 'safari';
export type ToolEntryAction = 'online' | 'download' | 'extension-store';

export interface ToolPageActions {
  useTargetId: string;
  pinHref: string;
}

export interface ToolMeta {
  path: string;
  /** 仅合并普通目录入口；旧 path、路由和收藏仍使用完整库存。 */
  catalogParent?: string;
  /** 首次加入工具箱目录的时间（含时区的 ISO 8601），供首页上新排序。 */
  addedAt?: string;
  component: LazyExoticComponent<JSXElementConstructor<ToolComponentProps>>;
  keywords: string[];
  icon: IconifyIcon | string;
  alternativeCategories?: ToolCategory[];
  pageActions?: ToolPageActions;
  i18n: {
    name: FullI18nKey;
    description: FullI18nKey;
    shortDescription: FullI18nKey;
    longDescription?: FullI18nKey;
    userTypes?: UserType[];
  };
}

export type ToolCategory =
  | 'string'
  | 'image-generic'
  | 'png'
  | 'number'
  | 'gif'
  | 'list'
  | 'json'
  | 'time'
  | 'csv'
  | 'video'
  | 'pdf'
  | 'audio'
  | 'xml'
  | 'office'
  | 'ai-creative'
  | 'system'
  | 'design'
  | 'security'
  | 'learning'
  | 'developer'
  | 'life'
  | 'network'
  | 'converters';

interface ToolDefinition {
  type: ToolCategory;
  alternativeCategories?: ToolCategory[];
  path: string;
  catalogParent?: string;
  addedAt?: ToolMeta['addedAt'];
  name: FullI18nKey;
  description: FullI18nKey;
  shortDescription: FullI18nKey;
  icon: IconifyIcon | string;
  keywords: string[];
  userTypes?: UserType[];
  /** 使用形式与用途分类独立；旧条目不填时仍为在线工具。 */
  formats?: ToolFormat[];
  platforms?: ToolPlatform[];
  pricing?: 'free' | 'freemium' | 'paid';
  publisher?: string;
  officialWebsite?: string;
  notice?: FullI18nKey;
  entryAction?: ToolEntryAction;
  /** 商店入口对应的浏览器，避免把单一商店误当成全部平台的安装入口。 */
  entryBrowser?: 'chrome' | 'edge' | 'firefox' | 'safari';
  /** 原包可来自作者或许可已核的本站镜像；均不自动安装或变更浏览器设置。 */
  offlineInstall?: {
    packageUrl: string;
    instructionsUrl: string;
    version?: string;
    selfHosted?: {
      sourceUrl: string;
      licenseUrl: string;
      noticeUrl: string;
    };
  };
}

// 已有工具继续由本应用渲染；收录入口只提供原站地址，不加载或复制另一套工具实现。
export type DefinedTool = ToolDefinition &
  (
    | { component: () => JSX.Element; externalUrl?: never }
    | { externalUrl: string; component?: never }
  );

export { getToolFormats, getToolActionKey, getToolHref } from './toolCatalog';

/** 从用户点击/键盘选择打开工具；外链另页且不携 opener，原站内工具沿用 SPA 导航。 */
export function openTool(
  tool: DefinedTool,
  navigate: (path: string) => void
): void {
  if (tool.externalUrl)
    window.open(tool.externalUrl, '_blank', 'noopener,noreferrer');
  else navigate(getToolHref(tool));
}

export interface ToolComponentProps {
  title: string;
  longDescription?: string;
}

export const defineTool = (
  basePath: ToolCategory,
  options: ToolMeta
): DefinedTool => {
  const {
    icon,
    path,
    keywords,
    component,
    i18n,
    alternativeCategories,
    catalogParent,
    addedAt,
    pageActions
  } = options;
  const Component = component;
  // 仅在匹配本工具时等待其元信息实际引用的命名空间；公共 UI 始终来自 translation。
  const metadataKeys = [
    i18n.name,
    i18n.description,
    i18n.shortDescription,
    i18n.longDescription
  ];
  const namespaces: I18nNamespaces[] = [
    'translation',
    ...validNamespaces.filter(
      (namespace) =>
        namespace !== 'translation' &&
        metadataKeys.some((key) => key?.startsWith(`${namespace}:`))
    )
  ];
  return {
    type: basePath,
    alternativeCategories,
    path: `${basePath}/${path}`,
    ...(catalogParent ? { catalogParent } : {}),
    ...(addedAt ? { addedAt } : {}),
    name: i18n.name,
    icon,
    description: i18n.description,
    shortDescription: i18n.shortDescription,
    keywords,
    userTypes: i18n.userTypes,
    component: function ToolComponent() {
      const { t } = useTranslation(namespaces);
      return (
        <ToolLayout
          icon={icon}
          pageActions={pageActions}
          type={basePath}
          i18n={i18n}
          fullPath={`${basePath}/${path}`}
        >
          <Component
            title={t(i18n.name)}
            longDescription={
              i18n.longDescription ? t(i18n.longDescription) : undefined
            }
          />
        </ToolLayout>
      );
    }
  };
};

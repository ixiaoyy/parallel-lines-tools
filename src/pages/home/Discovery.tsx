import { useEffect, useState } from 'react';
import type { I18nNamespaces } from '../../i18n';
import { useTranslation } from 'react-i18next';
import { Icon } from '@iconify/react';
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import BookmarkBorderRounded from '@mui/icons-material/BookmarkBorderRounded';
import BookmarkRounded from '@mui/icons-material/BookmarkRounded';
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';
import SyncRounded from '@mui/icons-material/SyncRounded';
import WbTwilightOutlined from '@mui/icons-material/WbTwilightOutlined';
import type { DefinedTool, ToolCategory } from '@tools/defineTool';
import { getToolHref } from '@tools/toolCatalog';
import { catalogTools } from '@tools/index';
import { externalApps } from '@tools/externalApps';
import {
  getRecentTools,
  illustratedTools,
  untilWorkbenchDayChanges,
  workbenchDay
} from '@tools/homeDiscovery';
import { getBookmarkedToolPaths, toggleBookmarked } from '@utils/bookmark';
import cat from '../../assets/workbench/bead-cat.webp';
import tower from '../../assets/workbench/lighthouse-model.webp';
import artwork from '../../assets/workbench/discovery.svg';
import './discovery.css';

const stories = [
  [
    'image-generic/bead-pattern',
    '照片变拼豆图纸',
    '配好颜色，算出用豆量',
    '拼豆图纸',
    'Photo to bead art',
    'Get a palette and bead counts',
    'Bead pattern'
  ],
  [
    'ai-creative/hunyuan-3d',
    '草图变 3D 模型',
    '让手绘作品立体起来',
    '腾讯混元 3D',
    'Sketch to 3D',
    'Give your drawings depth',
    'Hunyuan 3D'
  ],
  [
    'design/coolors',
    '找到漂亮的配色',
    '生成并收藏自己喜欢的色板',
    'Coolors',
    'Find a palette',
    'Generate and save your colors',
    'Coolors'
  ],
  [
    'office/excalidraw',
    '把想法画出来',
    '和同事一起在白板上构思',
    'Excalidraw',
    'Sketch an idea',
    'Draw together on a whiteboard',
    'Excalidraw'
  ]
] as const;
const illustrated = { bead: cat, model: tower };
const featured = [
  'photopea',
  'excalidraw',
  'obsidian',
  'localsend',
  'figma',
  'immersive-translate',
  'drawio',
  'zotero',
  'singlefile',
  'bitwarden',
  'coolors',
  'vscode'
];
const glyphs = new Set(featured.slice(0, 11));
const names = [
  '全部',
  '创意设计',
  '办公效率',
  '开发技术',
  '学习生活',
  '系统网络'
];
const translations = [
  'All',
  'Creative',
  'Office',
  'Developer',
  'Learning & life',
  'System & network'
];
const groups: ToolCategory[][] = [
  [],
  ['ai-creative', 'image-generic', 'video', 'design', 'audio', 'gif'],
  ['office', 'pdf', 'string'],
  ['developer', 'json', 'xml', 'csv'],
  ['learning', 'life', 'time', 'number'],
  ['system', 'network', 'security']
];
// 首页只写一句用途，商店、授权和平台详情仍沿用原目录。
const summaries: Record<string, string> = {
  photopea: '在线修图，支持 PSD 图层与蒙版',
  excalidraw: '用手绘白板记录灵感、梳理思路',
  obsidian: '用双向链接搭建个人知识库',
  localsend: '手机与电脑之间无线互传文件',
  figma: '和团队一起设计界面与原型',
  'immersive-translate': '对照阅读外语网页和文档',
  drawio: '绘制流程图、架构图和思维导图',
  zotero: '收集文献、整理笔记和引用'
};
const idOf = (tool: DefinedTool) => tool.path.split('/').at(-1)!;
const candidates = externalApps.filter((app) => app.path !== 'office/resume');
const picks = [
  ...featured.flatMap((id) => candidates.filter((tool) => idOf(tool) === id)),
  ...candidates.filter((tool) => !featured.includes(idOf(tool)))
];

// 近期上新只采用有登记日期的产品，避免把文件处理内部步骤和无日期条目当成新品。
const recent = getRecentTools(
  catalogTools.filter(
    (tool) =>
      externalApps.includes(tool) ||
      ['ai-creative/avatar-studio', 'time/time-zone-converter'].includes(
        tool.path
      )
  )
);

/** 目录中的直接下载项在推荐区只打开官网，安装包及许可说明仍由原资源页承接。 */
function entry(tool: DefinedTool) {
  return tool.entryAction === 'download' && tool.officialWebsite
    ? tool.officialWebsite
    : getToolHref(tool);
}

/** 使用原推荐插图和真实入口。按北京时间换日重新排布，手动切换不会改写收藏。 */
function Recommendations({ zh }: { zh: boolean }) {
  const [day, setDay] = useState(workbenchDay);
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const timer = window.setTimeout(
      () => setDay(workbenchDay()),
      untilWorkbenchDayChanges()
    );
    return () => window.clearTimeout(timer);
  }, [day]);
  const primary = offset ? stories.slice(2) : stories.slice(0, 2);
  if (day % 2 === 0) primary.reverse();
  return (
    <section className="px-recs" aria-labelledby="rec-heading">
      <div className="px-heading">
        <h2 id="rec-heading">
          <WbTwilightOutlined />
          {zh ? '今日推荐' : "Today's picks"}
        </h2>
        <button type="button" onClick={() => setOffset((value) => 1 - value)}>
          <SyncRounded />
          {zh ? '换一组' : 'Shuffle'}
        </button>
      </div>
      <div className="px-pair">
        {primary.map(
          ([path, title, desc, action, enTitle, enDesc, enAction]) => {
            const tool = catalogTools.find((item) => item.path === path);
            if (!tool) return null;
            const visual =
              illustratedTools[path as keyof typeof illustratedTools];
            const warm = visual === 'bead' || path === 'design/coolors';
            return (
              <a
                key={path}
                className={'px-story ' + (warm ? 'warm' : 'cool')}
                href={entry(tool)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <h3>{zh ? title : enTitle}</h3>
                <p>{zh ? desc : enDesc}</p>
                <span>
                  {zh ? action : enAction}
                  <ArrowForwardRounded />
                </span>
                {visual ? (
                  <img
                    src={illustrated[visual]}
                    alt=""
                    width="1200"
                    height="511"
                  />
                ) : (
                  <svg
                    className="px-art"
                    viewBox="0 0 340 162"
                    aria-hidden="true"
                  >
                    <use href={artwork + (warm ? '#colors' : '#sketch')} />
                  </svg>
                )}
              </a>
            );
          }
        )}
      </div>
    </section>
  );
}

export default function Discovery() {
  const { t, i18n } = useTranslation([
    'translation',
    'time'
  ] as I18nNamespaces[]);
  const zh = i18n.resolvedLanguage === 'zh';
  const [latest, setLatest] = useState(false);
  const [category, setCategory] = useState(0);
  const [limit, setLimit] = useState(8);
  const [saved, setSaved] = useState(getBookmarkedToolPaths);
  const entries = latest
    ? recent
    : picks.filter((tool) => !category || groups[category].includes(tool.type));

  useEffect(() => {
    const refresh = () => setSaved(getBookmarkedToolPaths());
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);

  return (
    <div className="px-wrap px-discovery">
      <Recommendations zh={zh} />
      <section className="px-directory-picks">
        <div className="px-heading">
          <div className="px-sections">
            {[
              zh ? '精选工具' : 'Featured',
              zh ? '最近上新' : 'Recently added'
            ].map((label, i) => (
              <button
                key={label}
                type="button"
                aria-pressed={latest === !!i}
                onClick={() => {
                  setLatest(!!i);
                  setLimit(8);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {!latest && (
            <div className="px-filters">
              {(zh ? names : translations).map((name, i) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={category === i}
                  onClick={() => {
                    setCategory(i);
                    setLimit(8);
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="px-grid">
          {entries.slice(0, limit).map((tool) => {
            const id = idOf(tool);
            const marked = saved.includes(tool.path);
            const title = t(tool.name);
            const label =
              t(marked ? 'toolHeader.unbookmark' : 'toolHeader.bookmark') +
              ' · ' +
              title;
            return (
              <article key={tool.path} className="px-tile">
                <a href={entry(tool)} target="_blank" rel="noreferrer">
                  <div className="px-tool">
                    {glyphs.has(id) ? (
                      <svg
                        width="38"
                        height="38"
                        viewBox="0 0 40 40"
                        aria-hidden="true"
                      >
                        <use href={artwork + '#' + id} />
                      </svg>
                    ) : (
                      <Icon
                        icon={tool.icon}
                        width="34"
                        height="34"
                        aria-hidden="true"
                      />
                    )}
                    <strong>{title}</strong>
                  </div>
                  <p>{zh && summaries[id] ? summaries[id] : t(tool.shortDescription)}</p>
                </a>
                <button
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-pressed={marked}
                  onClick={() => {
                    toggleBookmarked(tool.path);
                    setSaved(getBookmarkedToolPaths());
                  }}
                >
                  {marked ? <BookmarkRounded /> : <BookmarkBorderRounded />}
                </button>
              </article>
            );
          })}
        </div>
        {entries.length > limit && (
          <button
            className="px-more"
            type="button"
            onClick={() => setLimit((n) => n + 12)}
          >
            {zh ? '查看更多' : 'Show more'}
            <ExpandMoreRounded />
          </button>
        )}
      </section>
    </div>
  );
}

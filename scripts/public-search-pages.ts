import type { Plugin, ResolvedConfig } from 'vite';
import zhTime from '../public/locales/zh/time.json';
import {
  RESUME_IMPORT_URL,
  RESUME_OVERVIEW_PATH,
  TIME_ZONE_PATH,
  TOOLBOX_ORIGIN
} from '../src/tools/publicSearchPages';

const brand = '平行线工具箱';
const zoneCopy = zhTime.timeZoneConverter;
const resumeCopy = {
  title: '在线简历优化',
  description:
    '查看简历经历优化的前后示例，了解如何导入 Word 或文字版 PDF，在副本里修改简历并导出。'
};

const pageStyle = `<style>
  .search-entry,.search-entry *{box-sizing:border-box}
  .search-entry{width:min(100% - 2rem,54rem);margin:0 auto;padding:2.75rem 0 3.5rem;
    color:#172b42;font:16px/1.65 system-ui,sans-serif}
  .search-entry h1{font-size:clamp(1.9rem,5vw,2.65rem);line-height:1.15;margin:.65rem 0}
  .search-entry h2{font-size:1.2rem;margin-top:1.6rem}
  .search-entry p{max-width:66ch;margin:.55rem 0}
  .search-entry a{color:#07549b;text-underline-offset:.2em}
  .search-entry a:focus-visible{outline:2px solid #07549b;outline-offset:4px}
  .search-entry .search-action{display:inline-block;border-radius:.45rem;
    color:#fff;background:#07549b;padding:.62rem .95rem;text-decoration:none;font-weight:600}
  .search-entry .search-note{color:#44566b;font-size:.94rem}
  .search-entry ul{padding-left:1.35rem}
  .search-entry section{margin:1.6rem 0}
</style>`;

// React 接管前只沿用首页底色，不提前绘制另一套标题和工具区。
const homeStyle = `<style>
  body:has(> #root:empty){background:#fbf8f3;color:#23262b}
  @media (prefers-color-scheme:dark){body:has(> #root:empty){background:#1c1f20;color:#f3ece1}}
  #root + noscript a{display:inline-block;padding:0 1rem;line-height:44px;color:inherit;text-decoration:underline}
</style>`;

const escapeText = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      })[character]!
  );

/** 构建接线缺失时明确失败，不能生成标题或脚本仍指向首页的候选。 */
function replaceRequired(html: string, pattern: RegExp, value: string) {
  if (!pattern.test(html))
    throw new Error(`Public search HTML marker missing: ${pattern.source}`);
  return html.replace(pattern, () => value);
}

function heading(title: string, description: string) {
  return `<nav aria-label="工具箱"><a href="/">${brand}</a></nav>
    <h1>${escapeText(title)}</h1>
    <p>${escapeText(description)}</p>`;
}

/** 仅在浏览器禁用脚本时提供公开说明页入口，简历仍受发布开关控制。 */
function noScriptLinks(resumeEnabled: boolean) {
  return `<noscript><nav aria-label="常用工具">
    <a href="${TIME_ZONE_PATH}">时区换算</a>
    ${resumeEnabled ? `<a href="${RESUME_OVERVIEW_PATH}">简历优化</a>` : ''}
  </nav></noscript>`;
}

function resumeLanding(analyticsEnabled: boolean) {
  const canonical = TOOLBOX_ORIGIN + RESUME_OVERVIEW_PATH;
  const collector = 'https://stats.pingxingxian.space';
  // 静态说明页没有 SPA 入口；启用时只放行指定采集脚本及上报地址。
  const analyticsPolicy = analyticsEnabled
    ? `; script-src ${collector}/pingx.js; connect-src ${collector}/api/send`
    : '';
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'${analyticsPolicy}">
  <link rel="icon" type="image/png" sizes="96x96" href="/pingx-icon-96.png">
  <link rel="apple-touch-icon" sizes="180x180" href="/pingx-icon-180.png">
  ${analyticsEnabled ? `<script defer referrerpolicy="no-referrer" src="${collector}/pingx.js"></script>` : ''}
  <title>${resumeCopy.title} · ${brand}</title>
  <meta name="description" content="${escapeText(resumeCopy.description)}">
  <link rel="canonical" href="${canonical}">
  ${pageStyle}
</head>
<body style="margin:0;background:#f5f5fa">
  <main class="search-entry">
    ${heading(resumeCopy.title, resumeCopy.description)}
    <section aria-labelledby="resume-example">
      <h2 id="resume-example">工作经历怎么写得更具体？</h2>
      <p><strong>修改前：</strong>负责每周汇总销售数据。</p>
      <p><strong>修改后：</strong>每周汇总四个区域的销售数据，统一表头并复核异常记录，整理成周报供销售团队核对。</p>
      <p class="search-note">这是虚构示例。用真实的工作范围、动作和结果替代笼统描述，不编造数字。</p>
    </section>
    <section aria-labelledby="resume-steps">
      <h2 id="resume-steps">导入、编辑与导出</h2>
      <ol>
        <li>通过平行线账号登录，导入 Word 或可选中文字的 PDF。</li>
        <li>在副本中润色和修改，保留原稿。核对内容后再导出。</li>
      </ol>
      <a class="search-action" href="${RESUME_IMPORT_URL}">登录并开始优化简历</a>
      <p class="search-note">本说明页不接收文件。使用 AI 时，额度和费用以登录后的功能提示为准。</p>
    </section>
  </main>
</body>
</html>
`;
}

/** 生成公开说明页和站点地图，保留 Vite 的首页入口脚本、样式和安全策略。 */
export function renderPublicSearchPages(shell: string, resumeEnabled: boolean, analyticsEnabled = false) {
  const paths = resumeEnabled
    ? ['/', TIME_ZONE_PATH, RESUME_OVERVIEW_PATH]
    : ['/', TIME_ZONE_PATH];
  const base = replaceRequired(shell, /<\/head>/, `${pageStyle}</head>`);
  const zoneCanonical = TOOLBOX_ORIGIN + TIME_ZONE_PATH;
  const zoneHead = replaceRequired(
    replaceRequired(
      base,
      /<title>[^<]*<\/title>/,
      `<title>${zoneCopy.title} · ${brand}</title>`
    ),
    /<meta\s+name="description"[^>]*>/,
    `<meta name="description" content="${escapeText(
      zoneCopy.description
    )}" data-react-helmet="true">
    <link rel="canonical" href="${zoneCanonical}" data-react-helmet="true">`
  );
  const pages: Record<string, string> = {
    'index.html': replaceRequired(
      replaceRequired(shell, /<\/head>/, `${homeStyle}</head>`),
      /<div id="root"><\/div>/,
      `<div id="root"></div>${noScriptLinks(resumeEnabled)}`
    ),
    [`${TIME_ZONE_PATH.slice(1)}index.html`]: replaceRequired(
      zoneHead,
      /<div id="root"><\/div>/,
      `<div id="root"><main class="search-entry">
        ${heading(zoneCopy.title, zoneCopy.description)}
        <h2>${escapeText(zoneCopy.exampleTitle)}</h2>
        <p>${escapeText(zoneCopy.exampleText)}</p>
        <p>${escapeText(zoneCopy.privacy)}</p>
        <noscript><p>开启 JavaScript 后可以换算其他城市和日期。</p></noscript>
      </main></div>`
    ),
    'sitemap.xml': [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...paths.map(
        (path) => `  <url><loc>${TOOLBOX_ORIGIN}${path}</loc></url>`
      ),
      '</urlset>',
      ''
    ].join('\n')
  };
  if (resumeEnabled)
    pages[`${RESUME_OVERVIEW_PATH.slice(1)}index.html`] = resumeLanding(analyticsEnabled);
  return pages;
}

/** 只为已发布的功能生成公开文件；简历沿用现有发布开关，不另设一套权限。 */
export function publicSearchPages(): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'toolbox-public-search-pages',
    apply: 'build',
    configResolved(resolved) {
      config = resolved;
    },
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const index = bundle['index.html'];
        if (index?.type !== 'asset' || typeof index.source !== 'string')
          return this.error(
            'Public search pages require the built Toolbox index.html'
          );
        const pages = renderPublicSearchPages(
          index.source,
          config.env.VITE_RESUME_ENTRY_ENABLED === 'true',
          config.env.VITE_UMAMI_ANALYTICS_ENABLED === 'true'
        );
        index.source = pages['index.html'];
        for (const [fileName, source] of Object.entries(pages)) {
          if (fileName !== 'index.html')
            this.emitFile({ type: 'asset', fileName, source });
        }
      }
    }
  };
}

import { describe, expect, it } from 'vitest';
import { renderPublicSearchPages } from './public-search-pages';

const shell = `<html lang="zh-CN"><head>
<title>平行线工具箱</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'self'">
<meta name="description" content="工具箱首页" data-react-helmet="true">
<script type="module" src="/assets/index-candidate.js"></script>
</head><body><div id="root"></div></body></html>`;

describe('Toolbox public search assets', () => {
  it('emits a specific time zone document without dropping the current app shell', () => {
    const pages = renderPublicSearchPages(shell, false);
    const timezone = pages['time/time-zone-converter/index.html'];
    expect(timezone).toContain('<h1>时区换算</h1>');
    expect(timezone).toContain('洛杉矶到上海');
    expect(timezone).toContain('上海 09:30');
    expect(timezone).toContain(
      'https://tools.pingxingxian.space/time/time-zone-converter'
    );
    expect(timezone).toContain('Content-Security-Policy');
    expect(timezone).toContain('src="/assets/index-candidate.js"');
    expect(pages['index.html']).toContain('href="/time/time-zone-converter/"');
    expect(pages['sitemap.xml']).toContain(
      '<loc>https://tools.pingxingxian.space/time/time-zone-converter/</loc>'
    );
  });

  it('does not expose resume SEO pages or links while the feature is disabled', () => {
    const pages = renderPublicSearchPages(shell, false);
    expect(pages['office/resume-optimizer/index.html']).toBeUndefined();
    expect(pages['index.html']).not.toContain('/office/resume-optimizer');
    expect(pages['sitemap.xml']).not.toContain('resume');
  });

  it('lists the public resume overview, never the private import address, in the sitemap', () => {
    const pages = renderPublicSearchPages(shell, true);
    expect(pages['index.html']).toContain('href="/office/resume-optimizer/"');
    expect(pages['sitemap.xml']).toContain(
      '<loc>https://tools.pingxingxian.space/office/resume-optimizer/</loc>'
    );
    expect(pages['sitemap.xml']).not.toContain('/dashboard');
    const resume = pages['office/resume-optimizer/index.html'];
    expect(resume).toContain('<h1>在线简历优化</h1>');
    expect(resume).toContain('虚构示例');
    expect(resume).toContain(
      'https://pingxingxian.space/resume/dashboard/documents/import'
    );
    expect(resume).not.toContain('<script');
  });

  it('only grants the enabled standalone overview access to the fixed analytics paths', () => {
    const page = renderPublicSearchPages(shell, true, true)['office/resume-optimizer/index.html'];
    expect(page).toContain('referrerpolicy="no-referrer" src="https://stats.pingxingxian.space/pingx.js"');
    expect(page).toContain("default-src 'none'");
    expect(page).toContain('connect-src https://stats.pingxingxian.space/api/send');
  });
});

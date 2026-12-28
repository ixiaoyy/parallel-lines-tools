import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from '@playwright/test';

const origin = new URL(process.env.TOOLBOX_SMOKE_URL || 'http://127.0.0.1:15459').origin;
const browser = await chromium.launch({ headless: true, executablePath: process.env.TOOLBOX_BROWSER_EXE });
try {
  for (const [width, colorScheme] of [[1280, 'light'], [390, 'dark']]) {
    const context = await browser.newContext({
      viewport: { width, height: 820 }, colorScheme, serviceWorkers: 'block', locale: 'zh-CN'
    });
    let release;
    const scriptsReady = new Promise((resolve) => { release = resolve; });
    try {
      await context.route('**/*', async (route) => {
        const request = route.request();
        if (new URL(request.url()).origin !== origin) return route.abort();
        if (request.resourceType() === 'script') await scriptsReady;
        return route.continue();
      });
      const page = await context.newPage();
      await page.goto(origin, { waitUntil: 'commit' });
      // 等 HTML 解析完再检查，避免把尚未收到的简版首页误判为已移除。
      await page.waitForFunction(() => document.readyState !== 'loading');
      assert.equal(await page.locator('#root:empty').count(), 1);
      assert.equal(await page.locator('body').innerText(), '');
      const color = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      assert.equal(color, colorScheme === 'light' ? 'rgb(250, 251, 253)' : 'rgb(16, 20, 29)');
      const prefix = process.env.TOOLBOX_SMOKE_SCREENSHOT_DIR;
      if (prefix) await page.screenshot({ path: path.join(prefix, `before-${width}.png`) });
      release();
      await page.locator('main').getByRole('textbox', { name: '消息' }).waitFor();
      // 同屏保留推荐；进入文件处理后不再展示发现区。
      const picks = page.getByRole('region', { name: '今日推荐' });
      await picks.getByRole('link').first().waitFor();
      assert.equal(await picks.getByRole('link').count(), 2);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      assert.equal(await page.locator('main').first().evaluate((el) => getComputedStyle(el).backgroundColor), color);
      if (prefix) await page.screenshot({ path: path.join(prefix, `after-${width}.png`) });
      await page.getByRole('navigation').getByRole('link', { name: '文件处理中心' }).click();
      await picks.waitFor({ state: 'hidden' });
      await page.getByRole('link', { name: '搜索与收藏' }).click();
      await page.locator('main').getByRole('combobox').waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    } finally {
      release();
      await context.close();
    }
  }

  const withoutScripts = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: 'block' });
  try {
    await withoutScripts.route('**/*', route =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
    );
    const page = await withoutScripts.newPage();
    await page.goto(origin);
    await page.getByRole('link', { name: '时区换算' }).click();
    await page.getByRole('heading', { name: '时区换算', exact: true }).waitFor();
    await page.goto(origin);
    const resume = page.getByRole('link', { name: '简历优化' });
    assert.equal(await resume.getAttribute('href'), '/office/resume-optimizer/');
    await resume.click();
    await page.getByRole('heading', { name: '在线简历优化' }).waitFor();
  } finally { await withoutScripts.close(); }
  console.log('No temporary homepage before React; home palette and no-script links preserved');
} finally { await browser.close(); }

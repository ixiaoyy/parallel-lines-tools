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
      const initial = page.locator('.search-entry-home');
      await initial.getByRole('link', { name: '时区换算' }).waitFor();
      const color = await initial.evaluate((el) => getComputedStyle(el).backgroundColor);
      assert.equal(color, colorScheme === 'light' ? 'rgb(251, 248, 243)' : 'rgb(28, 31, 32)');
      assert.equal(await initial.getByRole('link', { name: '简历优化' }).getAttribute('href'), '/office/resume-optimizer/');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      const prefix = process.env.TOOLBOX_SMOKE_SCREENSHOT_DIR;
      if (prefix) await page.screenshot({ path: path.join(prefix, `before-${width}.png`) });
      release();
      await initial.waitFor({ state: 'detached' });
      await page.getByRole('combobox').last().waitFor();
      assert.equal(await page.locator('main').first().evaluate((el) => getComputedStyle(el).backgroundColor), color);
      if (prefix) await page.screenshot({ path: path.join(prefix, `after-${width}.png`) });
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
    await page.getByRole('link', { name: '简历优化' }).click();
    await page.getByRole('heading', { name: '在线简历优化' }).waitFor();
  } finally { await withoutScripts.close(); }
  console.log('Toolbox first paint matches home palette and keeps public links without scripts');
} finally { await browser.close(); }

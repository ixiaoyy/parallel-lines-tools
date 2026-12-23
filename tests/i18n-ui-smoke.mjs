import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import JSZip from 'jszip';

const base = 'http://127.0.0.1:5194';
const output = 'docs/evidence/i18n-20261117';
await fs.mkdir(output, { recursive: true });
const en = JSON.parse(await fs.readFile('public/locales/en/converters.json', 'utf8')).markdownToDocx;
const zh = JSON.parse(await fs.readFile('public/locales/zh/converters.json', 'utf8')).markdownToDocx;
const browser = await chromium.launch({ headless: true, channel: 'chrome' });
const failures = [];
const results = [];
async function switchTo(page, label) {
  await page.getByRole('combobox', { name: /^(Interface language|界面语言)$/ }).click();
  await page.getByRole('option', { name: label, exact: true }).click();
}
async function visibleLanguage(page) {
  const control = page.getByRole('combobox', { name: /^(Interface language|界面语言)$/ });
  await control.waitFor({ state: 'visible' });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'horizontal overflow');
}
try {
  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (error) => failures.push(error.message));
  await page.goto(base);
  await page.getByRole('heading', { level: 1, name: 'Everyday tasks, made simpler' }).waitFor();
  assert.equal(await page.title(), 'Parallel Lines Toolbox');
  assert.equal(await page.locator('meta[name="apple-mobile-web-app-title"]').getAttribute('content'), 'Parallel Lines Toolbox');
  assert((await page.locator('html').getAttribute('lang')).startsWith('en'));
  await visibleLanguage(page);
  await page.screenshot({ path: `${output}/desktop-en.png` });
  await switchTo(page, '简体中文');
  await page.getByRole('heading', { level: 1, name: '日常小事，顺手完成' }).waitFor();
  await page.reload();
  await page.getByRole('heading', { level: 1, name: '日常小事，顺手完成' }).waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
  await page.screenshot({ path: `${output}/desktop-zh.png` });
  results.push('desktop English browser detection, manual Chinese switch, refresh persistence, localized title and app metadata');

  await page.goto(`${base}/converters/markdown-to-docx`);
  await page.getByRole('button', { name: zh.convert, exact: true }).click();
  await page.getByText(zh.errors.empty, { exact: true }).waitFor();
  await switchTo(page, 'English');
  await page.getByText(en.errors.empty, { exact: true }).waitFor();
  const input = '# Multilingual sample\n\nKeep this input / 保留这段输入';
  await page.getByTestId('markdown-input').fill(input);
  await switchTo(page, '简体中文');
  assert.equal(await page.getByTestId('markdown-input').inputValue(), input);
  await page.getByRole('button', { name: zh.convert, exact: true }).click();
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('link', { name: zh.download, exact: true }).click();
  const download = await downloadEvent;
  const path = await download.path();
  assert(path);
  const zip = await JSZip.loadAsync(await fs.readFile(path));
  const document = await zip.file('word/document.xml').async('string');
  assert(document.includes('Multilingual sample'));
  assert(document.includes('保留这段输入'));
  results.push('localized empty-input error, input preservation while switching, actual DOCX download content');

  const mobileContext = await browser.newContext({ locale: 'en-US', viewport: { width: 320, height: 800 }, isMobile: true, deviceScaleFactor: 1 });
  const mobile = await mobileContext.newPage();
  mobile.setDefaultTimeout(20000);
  mobile.on('pageerror', (error) => failures.push(error.message));
  await mobile.goto(base);
  await mobile.getByRole('heading', { level: 1, name: 'Everyday tasks, made simpler' }).waitFor();
  await visibleLanguage(mobile);
  await mobile.screenshot({ path: `${output}/mobile-en.png` });
  await switchTo(mobile, '简体中文');
  await mobile.reload();
  await mobile.getByRole('heading', { level: 1, name: '日常小事，顺手完成' }).waitFor();
  await visibleLanguage(mobile);
  await mobile.screenshot({ path: `${output}/mobile-zh.png` });
  results.push('320px mobile visible selector, Chinese/English layout without horizontal overflow, refresh persistence');
  assert.deepEqual(failures, []);
  console.log(JSON.stringify({ results, pageErrors: failures }, null, 2));
} finally {
  await browser.close();
}

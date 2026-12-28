import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { read, utils, write } from 'xlsx';
import zh from '../../../../../public/locales/zh/translation.json';

function fixture(name: string, table: unknown[][]) {
  const book = utils.book_new();
  utils.book_append_sheet(book, utils.aoa_to_sheet(table), 'Sheet1');
  return {
    name,
    mimeType:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer
  };
}

test('从工具首页搜索，合并真实工作簿并下载，全程无文件请求', async ({
  page,
  context,
  baseURL
}) => {
  await page.addInitScript(() => localStorage.setItem('lang', 'zh'));
  const anomalies: string[] = [];
  page.on('pageerror', (error) => anomalies.push(error.message));
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!['http:', 'https:'].includes(url.protocol)) return route.continue();
    if (url.origin === new URL(baseURL!).origin && request.method() === 'GET')
      return route.continue();
    anomalies.push(`${request.method()} ${url.origin}${url.pathname}`);
    await route.abort();
  });

  await page.goto('/');
  await page.getByRole('link', { name: '搜索与收藏' }).click();
  await page
    .getByRole('combobox', { name: zh.hero.search.placeholder, exact: true })
    .fill('按表头合并');
  await page
    .getByRole('option')
    .filter({ hasText: 'Excel 按表头合并' })
    .click();
  await expect(page).toHaveURL(/\/office\/excel-merge$/);
  await expect(
    page.getByRole('heading', { name: 'Excel 按表头合并' })
  ).toBeVisible();
  await expect(page.getByText(/不会上传/)).toBeVisible();

  const select = page.getByTestId('excel-merge-files');
  const merge = page.getByRole('button', { name: '按表头合并', exact: true });
  await expect(merge).toBeDisabled();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '选择文件', exact: true }).click();
  await (
    await chooser
  ).setFiles([
    fixture('一月.xlsx', [
      ['姓名', '部门'],
      ['李雷', '销售']
    ]),
    fixture('二月.xlsx', [
      ['部门', '姓名', '金额'],
      ['技术', '韩梅梅', 123]
    ])
  ]);
  await merge.click();
  await expect(page.getByRole('status')).toHaveText('合并完成，共 2 行');
  await expect(
    page.getByRole('columnheader', { name: '来源文件' })
  ).toBeVisible();
  await expect(
    page.getByRole('row', { name: /韩梅梅 技术 123 二月.xlsx/ })
  ).toBeVisible();

  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载合并后的 Excel' }).click();
  const download = await downloaded;
  expect(download.suggestedFilename()).toBe('合并结果.xlsx');
  const file = await readFile((await download.path())!);
  const book = read(file);
  expect(
    utils.sheet_to_json(book.Sheets['合并结果'], { header: 1, defval: null })
  ).toEqual([
    ['姓名', '部门', '金额', '来源文件'],
    ['李雷', '销售', null, '一月.xlsx'],
    ['韩梅梅', '技术', 123, '二月.xlsx']
  ]);

  await page.getByRole('button', { name: '移除 二月.xlsx' }).click();
  await expect(
    page.getByRole('button', { name: '下载合并后的 Excel' })
  ).toHaveCount(0);
  await select.setInputFiles(
    fixture('重名表头.xlsx', [
      ['姓名', ' 姓名 '],
      [1, 2]
    ])
  );
  await merge.click();
  await expect(page.getByRole('alert')).toContainText(
    '「重名表头.xlsx」的 B 列表头「姓名」重复'
  );
  expect(anomalies).toEqual([]);
});

test('立即使用可键盘聚焦选文件区，固定仅新开确认入口', async ({
  page,
  context
}) => {
  await page.addInitScript(() => localStorage.setItem('lang', 'zh'));
  const pinUrl = 'https://pingxingxian.space/?pin-tool=excel-merge';
  const deskRequests: { method: string; url: string; body: string | null }[] =
    [];
  await context.route('https://pingxingxian.space/**', async (route) => {
    const request = route.request();
    deskRequests.push({
      method: request.method(),
      url: request.url(),
      body: request.postData()
    });
    await route.fulfill({
      contentType: 'text/html;charset=utf-8',
      body: '<title>固定确认替身</title><h1>固定确认替身</h1>'
    });
  });

  await page.goto('/office/excel-merge');
  const useNow = page.getByRole('button', { name: '立即使用' });
  const pin = page.getByRole('link', { name: '固定到工作台' });
  const upload = page.getByRole('region', { name: '选择 Excel 文件' });
  const chooser = page.getByRole('button', { name: '选择文件', exact: true });
  let pickerOpened = false;
  page.on('filechooser', () => {
    pickerOpened = true;
  });
  await expect(pin).toHaveAttribute('href', pinUrl);
  await expect(pin).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(pin).toHaveAccessibleDescription(
    '将在新标签页打开工作台，确认后才会固定。'
  );
  await useNow.focus();
  await page.keyboard.press('Enter');
  await expect(upload).toBeFocused();
  await expect(upload).toBeInViewport();
  await page.keyboard.press('Tab');
  await expect(chooser).toBeFocused();
  expect(pickerOpened).toBe(false);
  expect(deskRequests).toEqual([]);

  const popup = page.waitForEvent('popup');
  await pin.click();
  const desk = await popup;
  await expect(
    desk.getByRole('heading', { name: '固定确认替身' })
  ).toBeVisible();
  expect(deskRequests).toEqual([{ method: 'GET', url: pinUrl, body: null }]);
  await expect(page).toHaveURL(/\/office\/excel-merge$/);
  await expect(
    page.getByRole('heading', { name: 'Excel 按表头合并' })
  ).toBeVisible();
});

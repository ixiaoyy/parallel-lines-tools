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

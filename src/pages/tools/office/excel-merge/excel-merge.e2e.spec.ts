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
  const hit = page.getByRole('option').filter({ hasText: '文件处理中心' });
  await expect(hit).toHaveCount(1);
  await hit.click();
  await expect(page).toHaveURL(/\/\?view=files$/);
  const field = page.getByRole('textbox', { name: '消息' });
  const send = page.getByRole('button', { name:'发送', exact:true });
  await expect(send).toBeDisabled();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button',{name:'添加附件'}).click();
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
  await page.getByRole('button',{ name:'上移 二月.xlsx' }).click();
  await page.getByRole('button',{ name:'上移 一月.xlsx' }).click();
  await field.fill('按表头合并');
  await send.click();
  await page.getByRole('button',{name:'查看结果和原行'}).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByRole('row',{name:/韩梅梅 技术 123/})).toBeVisible();
  await expect(dlg.getByRole('region',{name:'来源'})).toContainText('二月.xlsx');
  await dlg.getByRole('button',{name:'关闭'}).click();
  const [download] = await Promise.all([page.waitForEvent('download'),page.locator('.fc-download').click()]);
  const book = read(await readFile((await download.path())!));
  expect(utils.sheet_to_json(book.Sheets['结果'], { header:1, defval:null })).toEqual([
    ['姓名','部门','金额'],['李雷','销售',null],['韩梅梅','技术',123]
  ]);
  expect(utils.sheet_to_json(book.Sheets['来源'],{header:1}).slice(1)).toEqual([
    [2,'第 1 份 · 一月.xlsx · 第 2 行'],[3,'第 2 份 · 二月.xlsx · 第 2 行']
  ]);
  await page.getByRole('button',{name:'新对话'}).click();
  await expect(page.locator('.fc-download')).toHaveCount(0);
  const select = page.locator('.file-center input[type=file]');
  await select.setInputFiles(fixture('二月.xlsx',[['姓名'],['匿名']]));
  await page.getByRole('button',{name:'移除 二月.xlsx'}).click();
  await select.setInputFiles(fixture('重名表头.xlsx',[['姓名',' 姓名 '],[1,2]]));
  await field.fill('按表头合并');
  await send.click();
  await expect(page.getByRole('alert')).toContainText('「重名表头.xlsx」的 B 列表头「姓名」重复');
  expect(anomalies).toEqual([]);
});

test('旧地址只预填中心对话并聚焦，固定仅新开确认入口', async ({
  page,
  context
}) => {
  await page.addInitScript(() => localStorage.setItem('lang', 'zh'));
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    return ['127.0.0.1','localhost'].includes(url.hostname) || url.protocol === 'blob:' ? route.continue() : route.abort();
  });
  const pinUrl = 'https://pingxingxian.space/?pin-tool=file-center';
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
  const pin = page.getByRole('link', { name: '固定到工作台' });
  const field = page.getByRole('textbox',{name:'消息'});
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('按表头合并');
  await expect(page.locator('.fc-download')).toHaveCount(0);
  await expect(pin).toHaveAttribute('href', pinUrl);
  await expect(pin).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(pin).toHaveAccessibleDescription(
    '将在新标签页打开工作台，确认后才会固定。'
  );
  expect(deskRequests).toEqual([]);

  const popup = page.waitForEvent('popup');
  await pin.click();
  const desk = await popup;
  await expect(
    desk.getByRole('heading', { name: '固定确认替身' })
  ).toBeVisible();
  expect(deskRequests).toEqual([{ method: 'GET', url: pinUrl, body: null }]);
  await expect(page).toHaveURL(/\/\?view=files$/);
  await expect(field).toHaveValue('按表头合并');
});

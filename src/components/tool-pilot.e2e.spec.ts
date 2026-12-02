import { expect, test } from '@playwright/test';

const cases = [
  { path: '/office/excel-merge', title: '在线合并多个 Excel 表格', related: 'CSV 转 JSON', href: '/csv/csv-to-json' },
  { path: '/image-generic/compress', title: '在线图片压缩', related: '裁剪图片', href: '/image-generic/crop' }
];

for (const item of cases) {
  test(item.title, async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('lang', 'zh');
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async (url: string) => { window.sessionStorage.setItem('test-copy', url); } }
      });
    });
    await page.goto(item.path + '?draft=hiddendata#test');
    await expect(page).toHaveTitle(new RegExp(item.title));
    const url = 'https://tools.pingxingxian.space' + item.path;
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', url);
    await expect(page.getByRole('region', { name: '使用示例' }).getByRole('link', { name: item.related }))
      .toHaveAttribute('href', item.href);
    await page.getByRole('button', { name: '复制工具链接' }).click();
    await expect(page.getByText('已复制工具链接')).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem('test-copy'))).toBe(url);
    await page.evaluate(() => {
      navigator.clipboard.writeText = async () => { throw new Error('clipboard denied'); };
    });
    await page.getByRole('button', { name: '复制工具链接' }).click();
    const fallback = page.getByRole('textbox', { name: /请手动复制/ });
    await expect(fallback).toBeFocused();
    await expect(fallback).toHaveValue(url);
  });
}

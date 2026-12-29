import { expect, test } from '@playwright/test';

test('旧压缩链接转入文件中心，分享不带入参数或对话', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('lang', 'zh');
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async (url: string) => { window.sessionStorage.setItem('test-copy', url); } }
      });
    });
    await page.goto('/image-generic/compress?draft=hiddendata#test');
    await expect(page).toHaveTitle(/文件处理中心/);
    const url = 'https://tools.pingxingxian.space/?view=files';
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', url);
    await expect(page.locator('main a[href="/image-generic/compress"]')).toHaveCount(0);
    await expect(page.getByRole('textbox',{name:'消息'})).toHaveValue('');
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

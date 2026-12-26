import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ListCompareOperator from './ListCompareOperator';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ i18n: { resolvedLanguage: 'zh' } })
}));

beforeEach(() => {
  // MUI 的卸载哨兵在浏览器会被忽略，happy-dom 12 会误传给 Node 定时器。
  const cancel = globalThis.cancelAnimationFrame;
  vi.stubGlobal('cancelAnimationFrame', (handle: number) => {
    if (handle !== -1) cancel(handle);
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('shows grouped results and flags them as stale until the next comparison', () => {
  render(<ListCompareOperator />);
  fireEvent.click(screen.getByRole('button', { name: '开始核对' }));
  expect(screen.getByRole('alert')).toHaveTextContent('还没有内容');
  fireEvent.change(screen.getByRole('textbox', { name: '名单 A' }), { target: { value: '001\n1\nAlice\nAlice' } });
  fireEvent.change(screen.getByRole('textbox', { name: '名单 B' }), { target: { value: '001\nalice' } });
  fireEvent.click(screen.getByRole('button', { name: '开始核对' }));
  const onlyA = within(screen.getByRole('heading', { name: '仅 A 有 · 3' }).closest('article')!);
  expect(onlyA.getByText('1 Alice Alice')).toBeVisible();
  fireEvent.click(screen.getByRole('checkbox', { name: '忽略英文字母大小写' }));
  expect(screen.getByRole('alert')).toHaveTextContent('下方仍是上次');
  expect(screen.getByRole('button', {name:'下载仅 A 有'})).toBeDisabled();
  expect(screen.getByRole('button', {name:/下载完整报告/})).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '开始核对' }));
  expect(screen.getByRole('heading', { name: '两边都有 · 2' })).toBeVisible();
  expect(screen.getByRole('heading', { name: '仅 A 有 · 2' })).toBeVisible();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByRole('button', {name:/下载完整报告/})).toBeEnabled();
  fireEvent.click(screen.getByRole('button', {name:/重复项 · 1 组/}));
  const duplicates = within(screen.getByRole('region', {name:'重复项'}));
  expect(duplicates.getAllByText('Alice')).toHaveLength(2);
  expect(duplicates.getByText('4')).toBeVisible();
});

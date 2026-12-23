/** 显式开启后在首屏空闲加载第一方采集器；不触碰工具输入、文件或结果内容。 */
export function installUmami(): void {
  if (import.meta.env.VITE_UMAMI_ANALYTICS_ENABLED !== 'true' || location.origin !== 'https://tools.pingxingxian.space') return;
  const load = () => {
    // 首页和任意工具共用一份适配器，页面类型由适配器在每次路由切换时归类。
    if (document.getElementById('pl-umami-loader')) return;
    const script = document.createElement('script');
    script.id = 'pl-umami-loader';
    script.src = 'https://stats.pingxingxian.space/pingx.js';
    script.async = true;
    script.referrerPolicy = 'no-referrer';
    document.head.append(script);
  };
  const schedule = () => {
    if (typeof window.requestIdleCallback === 'function')
      window.requestIdleCallback(load, { timeout: 2000 });
    else window.setTimeout(load, 1000);
  };
  if (document.readyState === 'complete') schedule();
  else window.addEventListener('load', schedule, { once: true });
}

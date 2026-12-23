// 首页先并行下载搜索和分类组件，不等主题、图标与路由初始化；工具直达页仍按需加载。
if (window.location.pathname === '/') {
  void import('./pages/home').catch(() => {
    // 预加载不接管渲染，加载错误仍由原来的 React.lazy 路由处理。
  });
}

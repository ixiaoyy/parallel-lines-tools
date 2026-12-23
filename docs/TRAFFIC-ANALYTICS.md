# 工具箱访问统计

工具箱使用 PingX 自托管 Umami。同一个 Umami Website ID，以 `tools` 标签区分。不开启独立报表、Redis 队列或数据库。
准备好公共 Umami 脚本和收集入口后，发布构建设置 `VITE_UMAMI_ANALYTICS_ENABLED=true`；默认关闭。
首页、分类页和工具页的直达或站内切换均计浏览；只提交归一化页面类型，不采集上传、复制、下载、输入或转换结果。

# Reactive Resume `v6.1.2` 工具箱隔离补丁

交付范围见 [开发方案](../../docs/reactive-resume-integration.md)。此目录不包含上游副本、不启动服务，不更改工具箱现有发布。

- `private-tool.patch` 仅用于 [上游 `v6.1.2`](https://github.com/reactive-resume/reactive-resume/releases/tag/v6.1.2)：照片等附件只允许所有者的登录会话读取、拒绝缓存，不开放可转交 PDF 下载或网页预览，不允许把私密简历设成公开。原版浏览器本地 PDF／Word 导出未改。自定义 OIDC 启用 PKCE、关闭邮箱自动关联；本地仍可用合成邮箱账号验证，不是生产单点登录的完整配置。
- 补丁仅部署到全新独立的数据库和附件存储；不接手旧版已公开的记录、历史令牌或缓存。保留上游 MIT 许可证和版权声明。

## 定向验证（无需 Docker）

使用干净的上游 `v6.1.2` 验证副本，在该副本中先 `git apply --check <private-tool.patch 的绝对路径>`，通过后应用补丁。使用 Node.js 22.14 或兼容版本运行 `node --experimental-vm-modules <test-private-tool.mjs 的绝对路径> <已应用补丁的上游目录的绝对路径>`。该用例执行真实照片和 PDF HTTP 处理函数，用测试身份及内存文件代替数据库和存储；不代表双账号端到端验收。

## 双账号运行验收（旧候选已部分通过，新候选尚未验收）

仅在明确恢复验证后启动本机专用实例，用全新独立 PostgreSQL、合成账号 A/B、合成文档和本地模拟接口。应用只绑定回环地址，数据库不发布端口，不配置真实模型密钥。按以下顺序做一次最小检查，遇首个影响发布结论的阻塞先报告：

1. A/B 分别创建私密简历和版本、读取各自审阅结果，保存后重新打开；对方及未登录会话不得看到它们。验证修改和复制后归属不变。
2. A 上传合成照片，A 能预览，B 和退出后的会话不能取得照片；原版公开分享、网页预览和可转交 PDF 地址不能访问私有文件。同一浏览器换号不得恢复 A 的未保存草稿和缩略图。
3. A/B 各从编辑器正常下载自己的 PDF 和 Word；打开确认中文可读、正文可选中或编辑，照片不丢。验证正式工具箱子路径或主站登录是后续工作，不修改真实客户端和网关。

单点登录的真实身份绑定和回跳、工具箱子路径、AI 抽取脱敏及真实模型质量另验。测试失败保留证据，即停掉本次专用实例，不重启其它服务。

## Word 照片补丁（第二步）

在同一锁定版本上另应用 word-photo.patch。只修改编辑器的 Word 下载和原版 DOCX 页眉，不改变 PDF、ODT、求职信或公开 API 导出。仅接受当前站点照片路径上的 PNG/JPEG（10 MiB 上限、最长边 96 像素、不放大、读取超时 10 秒）；带照片的简历在图片不可读取或来源不受支持时提示失败，而不是下载一个偷偷掉照片的文件。

不启动应用也可验收两处：运行 node test-word-photo-loader.mjs 并传入已应用补丁的 use-resume-export.ts 绝对路径；用锁定上游依赖运行 test-word-photo-builder.ts（放到上游 packages/docx/src 作为测试输入），核对文档是否嵌有图片和隐藏照片不输出。完整浏览器验收仍以合成文件实测，不以定向用例代替。


## 导入与普通写作审阅隐私补丁

在同一上游版本依次应用 private-tool.patch、word-photo.patch、import-privacy.patch。DOCX 在浏览器抽取文本并识别中文栏目，保留旧校对与确认保存；后台 AI Word 原文件入口拒绝执行。普通写作审阅只取总结、工作、教育、项目和技能可改写段落，已知姓名、邮箱或电话出现在段落中时跳过该段，不重写或掩盖原稿。该约束只验证普通写作审阅，不代表助手、岗位定向和主动使用 AI 的 PDF 等其他入口已经全部满足敏感数据保护。


## 岗位匹配与助手读取简历的隐私补丁

在导入隐私补丁后应用 model-context-privacy.patch。岗位匹配提示和助手读取简历改用原版可见履历摘要（最多 12,000 字符）；跳过含已知直接联系信息的片段、不给模型原始简历结构或图片、岗位默认不发送私人备注。助手仍以原有段落标识生成可审阅提案，后台校验原稿不变；没有新范围标记的历史整份简历快照不再进入模型上下文。模型主动读取用户明确选择的附件或其他资料不在本条证明范围。


## 工具箱子路径补丁

依次应用已有补丁后应用 toolbox-base.patch。构建和运行均设 PINGX_RESUME_BASE_PATH=/resume（空值保留原版根路径）；APP_URL 仍填工具箱域名的 origin、不带路径。正式网关需转发完整 /resume/ 请求，应用自身只在内部拆前缀。OAuth 客户端回调须精确绑定 /resume/api/auth/callback/custom，Cookie 限于 /resume。不得把项目的 QA 账户或配置用于正式发布。

## 主站登录、撤销及换号

在 `toolbox-base.patch` 后按顺序应用 `main-identity-client.patch`、`main-session-binding.patch`、`main-session-browser.patch`。身份桥要已启用统一浏览器会话并登记独立客户端；简历端使用 `OAUTH_CLIENT_ID=parallellines-resume`、对应的独立 `OAUTH_CLIENT_SECRET` 和 `OAUTH_DISCOVERY_URL=https://pingxingxian.space/auth/oidc/.well-known/openid-configuration`。不配置手工覆盖授权、令牌或用户信息端点。凭据只经部署方的秘密配置注入，不放在文档、镜像或浏览器中。这些前提不等于已在生产启用。

回调从身份桥的 UserInfo 取本次主站绑定，由 Better Auth 核对 ID token 的主体；绑定写入简历独立库已有的限时验证记录，按本地会话 ID 关联，不加表、不修改原稿。业务请求及原生账户接口只接受有效的主站绑定；同一批业务请求只复核一次，不跨请求缓存。确认退出时，旧会话不能继续使用；身份服务失败时临时拒绝请求并保留草稿。打开的标签页在重新获得焦点、收到换号通知或业务返回 401 时复核，并只清本次简历会话的恢复稿和缩略图；不承诺离线页面即时消失。

轻量检查（最后一个参数为已应用所有补丁的上游源码路径）：

```text
node --experimental-vm-modules --experimental-strip-types test-main-session.mjs <patched-upstream>
node --experimental-vm-modules test-main-session-browser.mjs <patched-upstream>
```

上述检查使用合成身份、模拟权威响应与浏览器存储。发布前须用含这些补丁的新镜像从真实工具箱子路径回跳，观察主站退出、同账号重登、A 切 B，以及故障保稿；不能使用旧镜像的结果替代。若退出工具端，原生 sign-out 负责结束本地会话；本补丁验证的是主站撤销传到工具端，不将本地退出宣称为全站登出。

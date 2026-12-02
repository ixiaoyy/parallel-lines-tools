# 主站同域简历发布接线

此配方只用于包含 `main-cookie-session.patch` 和 `wallet-review.patch` 的新候选。原 `compose.acceptance.yml` 仅用于保留旧验收状态，不能用于新版。现阶段不启用任何公开入口。

1. 从已通过同域候选检查的单次 CI 取得镜像。用产物回执核验镜像身份，不在本机或服务器重编。保持旧实例和卷不动；新版使用独立 `pingx-resume-main` 项目，数据库不加入网关网络、应用不发布宿主端口。
2. 从受保护配置注入 `RESUME_IMAGE`、`RESUME_POSTGRES_IMAGE`（已认可 PostgreSQL 17 的摘要）、`RESUME_PROXY_NETWORK`、`RESUME_DB_PASSWORD`、`RESUME_RUNTIME_SECRET` 与 `RESUME_ENCRYPTION_SECRET`。后两个是应用运行密钥，不是登录客户端或模型凭据。不配置 OIDC、模型 API Key 或站点别名。不要输出展开后的 Compose 环境。
3. 按主站现有发布流程交付 `/api/v1/workspace/ai/resume-review`，保留 `WORKSPACE_RESUME_REVIEW_ENABLED=false`。使用主站 HTTPS 虚拟主机的 `deploy/nginx/candidates/main-resume.conf`，先按实际网关与验收来源做受限接入。不要挂到 tools 子域，也不要让新旧实例共享内部别名。先核同域登录回跳、两账号归属、退出撤销、原稿与副本及两类导出。
4. 单独获准一次真实结算后，确认目标 New API 已有工作台票据能力和用户钱包绑定，给测试账号配置明确额度，再开启 `WORKSPACE_RESUME_REVIEW_ENABLED=true`。用合成中文履历核一次审阅、原稿不变、原生钱包明细；检查额度不足和未绑定反馈，不能用本地 AI 事件代替扣费回执。现有 Desk、Chat 及其它模型额度路径不变。
5. 通过验收并获准公开后，才在主站工作台和工具箱发布中开启 `VITE_RESUME_ENTRY_ENABLED=true`。接管后再依原身份桥回退记录撤去旧简历专用客户端；未验收前不得提前撤旧入口或清除旧卷。

回退时先关闭简历扣费开关和两个目录入口，停止新付费请求；等在途请求结束，再撤同域路由或停止新版项目。已有钱包明细、主站会话及两套独立卷均保留。默认以合成数据、新卷验收；如需保留旧实例的数据，由明确批准和可恢复的迁移处理，不合并或覆盖现有卷。

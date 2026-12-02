# 简历工具候选包

工作台入口目标为 `/resume/`。工具箱版首页直达原版导入流程；未登录先走主站登录，再回到导入页。此目录不发布正式入口。

将候选提交明确推送到工具箱的 `ci/resume-candidate/**` 分支，才会启动 [Build resume candidate](../../.github/workflows/resume-candidate.yml)。不在开发机或生产服务器编译。该工作流锁定 Reactive Resume v6.1.2 源码提交，按固定顺序应用补丁，在 GitHub 的 Linux amd64 运行器上构建一次；不读取生产凭据、不创建 Release、不推送镜像仓库。候选镜像包含供运行所需的开源组件与编译产物，不另行打包上游源码。

成功运行的 **Artifacts** 中，`resume-amd64-<工具箱提交>` 包含 `resume-amd64.tar.gz` 和 `identity.txt`，保留七天。前者是可直接导入 Docker 的镜像，后者依次列出镜像 ID、镜像标签、上游提交。服务器隔离验收和正式发布使用同一已验镜像，不在服务器重复构建。

**仅在已授权的目标服务器**导入：解开 Actions 的 artifact 外层 ZIP 后，在两个文件所在目录执行以下命令。它只导入镜像并核对身份，不启动容器、不改路由、不碰原有数据。

```sh
docker load -i resume-amd64.tar.gz &&
  read -r expected image upstream < identity.txt &&
  test "$(docker image inspect --format '{{.Id}}' "$image")" = "$expected"
```

构建成功只证明产物完整，不代表真实主站回跳、两个账号的退出/换号、整份中文简历润色质量或 PDF/Word 实际导出已验收。失败的运行没有可上线候选；不退回用旧镜像冒充这一版。

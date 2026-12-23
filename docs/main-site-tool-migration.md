# 主站工具迁移验收记录

状态：本地迁移进行中。工具箱目录仍跳旧入口；主站、网关和生产数据没有改动。

| 工具 | 目前的本地实现 | 切换入口前的验收条件 |
| --- | --- | --- |
| Excel 公式速查、列表对比 | `src/features/excelFormulaGuide/` 已迁入全部课件、搜索、本地表格处理、公式试算与工作簿读写（已锁定 `@formulajs/formulajs@4.6.1`、`xlsx@0.20.3`、`xlsx-calc@0.9.2` 及 `jstat`/`xlsx-calc` 许可归属）；`src/features/listCompare/` 与 `src/pages/tools/office/excel-formulas/index.tsx` 已接入 `/office/excel-formulas`（支持 `?op=compare`、公式试算、`.xlsx` 读写与练习表下载）。本地 258 项单元测试、TypeScript 类型检查、生产构建及浏览器实测通过；目录卡片暂保留旧外链。 | 发布新版工具箱静态站后，在 `tools.pingxingxian.space/office/excel-formulas`（含 `?op=compare`）完成线上复核，再切换工具箱与工作台链接并在主站旧地址保留兼容跳转。 |
| 拼豆图纸 | `src/features/beadPattern/` 已迁入颜色、量化、绘制、图纸/材料清单导出及 React 工作区（`CropSelector.tsx`、`BeadPatternWorkspace.tsx`），已接入 `/image-generic/bead-pattern`。本地单元测试、生产构建及浏览器实测通过（裁剪、画笔、撤销、编号图纸、材料清单、PNG/CSV/打印按钮）；目录卡片暂保留旧外链。 | 发布新版工具箱静态站后，在 `tools.pingxingxian.space/image-generic/bead-pattern` 完成线上复核，再切换工具箱与工作台链接并在主站旧地址保留兼容跳转。 |
| 简历优化 | 标志与本地导入模式修复已合入配方并完成 CI 打包（`run 47772335062`），当前镜像配方仍运行主站同域 Cookie 模式；迁往 `tools.pingxingxian.space/resume/` 需改为独立 OIDC 客户端、真实昵称与按当前用户钱包扣费接线。 | 1) 先完成主站同域修复镜像上传、切换及标志/导入页实看；2) 迁至 `tools.pingxingxian.space/resume/` 时严禁转发 `__Host-pl-unified`，须通过专用 OIDC 客户端、稳定 `sub` 映射、真实昵称与用户钱包授权完成双账号隔离、原稿/副本、导出及真实扣费验收。 |
| PDF 翻译 | 主站保留未接到页面路由的前端、已注册的 `/api/v1/pdf-translations` 接口和上传网关规则；已复核五个仓库源码，除 `ParallelLines` 自身外无其他前端或子项目调用。 | 继续保持不公开；在生产网关/API 日志核清是否仍有外部调用并留存恢复方案前，不删除旧接口、不开放上传或收费。 |

新入口通过验收后，再更新工具箱目录、工作台及主站旧地址的兼容跳转。保留旧深链、查询参数和在用资料；简历与静态工具分别发布。

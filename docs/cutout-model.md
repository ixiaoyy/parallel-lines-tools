# 本机抠图权重与发行

仅使用 `scripts/cutout-model-lock.json` 固定的 IMG.LY 原始 IS-Net 量化权重。运行时以单线程 CPU 调用现有 `onnxruntime-web/wasm`，复用项目已有的两个同源 WASM 资源，不启用旧 `@imgly/background-removal` CDN 版本，也不接收原图上传。

## 准备可验证的构建

1. 在工具箱仓库运行 `node scripts/prepare-cutout-model.mjs`，通过 curl 获取官方固定的 Git LFS 对象。仅接受上游指针声明的长度和 SHA-256；已准备的数据重用，不自动覆盖。权重缓存于既有忽略目录 `.media-core/background-isnet/`，不提交大文件。
2. 复用已准备好的常规媒体核心。需要验证自动抠图的候选构建应显式设置 `TOOLBOX_REQUIRE_CUTOUT=1` 并运行现有构建命令；也可用 `TOOLBOX_CUTOUT_MODEL` 指向已核实的权重。指定了文件但错版、缺失，构建即失败。没有准备权重且未要求自动模式的日常构建仍只提供纯色和画笔功能，并在页面明示原因。
3. 确认 `dist/assets/` 含固定模型、现有 WASM 和 `cutout-*` 原始许可材料，检查实际静态候选的网络记录、启动资源、图片边缘与设备性能，再审批发布。本地验证不等于生产自动发布已启用模型；现有发布工作流未改。如下一次要求上线自动模式，发布负责人须先接上上述校验步骤，不能只推送功能源码后假定模型就绪。

## 来源边界

`licenses/cutout/` 保留 [IMG.LY 固定提交](https://github.com/imgly/background-removal-js/tree/deeac926b28b16663e445f73c5ebda041c1ab4d4) 的仓库许可与模型数据归属文件，以及 [DIS 固定提交](https://github.com/xuebinqin/DIS/tree/b6764e20381f6f42a70f83fa3324181529ed1403) 的许可证。上游数据声明标为 MIT，所链接的 DIS 仓库许可证为 Apache-2.0，IMG.LY 仓库为 AGPL；分别留存，不将三者合并或推断可对外再授权。涉及公开再分发时以实际采用的权重、转换来源和发布版本为单位核对对应材料。此次只准备与验证本地候选。

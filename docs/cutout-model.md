# 本机抠图权重与发行

仅使用 `scripts/cutout-model-lock.json` 固定的 IMG.LY 原始 IS-Net 量化权重。运行时以单线程 CPU 调用现有 `onnxruntime-web/wasm`，复用项目已有的两个同源 WASM 资源，不启用旧 `@imgly/background-removal` CDN 版本，也不接收原图上传。

## 准备可验证的构建

1. 在工具箱仓库运行 `node scripts/prepare-cutout-model.mjs`，通过 curl 获取官方固定的 Git LFS 对象。仅接受上游指针声明的长度和 SHA-256；已准备的数据重用，不自动覆盖。权重缓存于既有忽略目录 `.media-core/background-isnet/`，不提交大文件。
2. 复用已准备好的常规媒体核心。需要验证自动抠图的候选构建应显式设置 `TOOLBOX_REQUIRE_CUTOUT=1` 并运行现有构建命令；也可用 `TOOLBOX_CUTOUT_MODEL` 指向已核实的权重。指定了文件但错版、缺失，构建即失败。没有准备权重且未要求自动模式的日常构建仍只提供纯色和画笔功能，并在页面明示原因。
3. 正式静态发布工作流 `release-site.yml` 设置 `TOOLBOX_REQUIRE_CUTOUT=1`，构建前运行固定权重准备脚本。构建后 `scripts/check-static-http.py` 复核模型长度和摘要、两个 ONNX Runtime 文件、四份许可材料以及封装容器的实际 HTTP 响应。任何一项不通过均不发布该包。上线后仍需在浏览器中核对自动模式的加载和透明 PNG 成品，构建成功不代表线上可用。

## 来源边界

`licenses/cutout/` 保留 [IMG.LY 固定提交的模型声明](https://github.com/imgly/background-removal-js/blob/deeac926b28b16663e445f73c5ebda041c1ab4d4/packages/web-data/ThirdPartyLicenses.json) 和仓库许可，以及 [DIS 固定提交](https://github.com/xuebinqin/DIS/tree/b6764e20381f6f42a70f83fa3324181529ed1403) 的许可证。发行的是该提交所指的未修改量化权重，模型数据声明为 MIT；DIS 代码和评估指标为 Apache-2.0，IMG.LY 仓库为 AGPL。三者分别留存，模型条款随 `cutout-NOTICE.txt` 提供，不发布训练集或捆绑 IMG.LY 的背景移除程序。

/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import tsconfigPaths from 'vite-tsconfig-paths';
import packageJson from './package.json';
import { releasePolicy } from './scripts/release-policy';
import upstream from './upstream-base.json';
import path from 'node:path';
import fs from 'node:fs';
import { readMediaCoreInfo } from './scripts/media-core-info';
import { toolboxSearchIndex } from './scripts/search-index';
import { publicSearchPages } from './scripts/public-search-pages';
import { avatarChatPreview } from './scripts/avatar-chat';
import { cutoutAssets } from './scripts/cutout-build';

// 源码包不依赖 .git 也可独立构建；本地候选不冒充新的已提交版本。
const commitHash = `${upstream.commit.slice(0, 7)}-${upstream.candidate}`;
const releaseModules = new Set<string>();
// 首包提供中英全局 UI；工具词条和其他语言继续按需读取原 JSON。
const defaultZhResources = {
  translation: JSON.parse(
    fs.readFileSync('public/locales/zh/translation.json', 'utf8')
  )
};
const defaultEnResources = {
  translation: JSON.parse(
    fs.readFileSync('public/locales/en/translation.json', 'utf8')
  )
};
const mediaLock = fs.existsSync('media-core.lock.json')
  ? JSON.parse(fs.readFileSync('media-core.lock.json', 'utf8'))
  : null;
const preparedCoreDirectory = process.env.TOOLBOX_MEDIA_CORE_DIR;
// 单元测试使用已有的模块替身，不新增下载生产 WASM 的前置；正式构建仍必须核对锁定核心。
const unitTestsOnly =
  process.env.VITEST === 'true' &&
  process.env.TOOLBOX_REQUIRE_MEDIA_CORE !== '1';
const mediaCore = unitTestsOnly
  ? null
  : readMediaCoreInfo(
      preparedCoreDirectory || (mediaLock ? '.media-core/runtime' : undefined)
    );
const requireVerifiedCore =
  !unitTestsOnly &&
  (process.env.TOOLBOX_REQUIRE_MEDIA_CORE === '1' ||
    (mediaLock && !preparedCoreDirectory));
if (requireVerifiedCore && (!mediaCore || !mediaCore.validated))
  throw new Error(
    'Public deployment requires the prepared media core and corresponding source receipt'
  );
if (
  process.env.TOOLBOX_REQUIRE_MEDIA_CORE === '1' &&
  (!mediaLock ||
    !mediaCore ||
    mediaCore?.version !== mediaLock.version ||
    mediaCore.source.sha256 !== mediaLock.source.sha256)
)
  throw new Error(
    'Public deployment core must match the committed corresponding-source lock'
  );

// https://vitejs.dev/config https://vitest.dev/config
export default defineConfig({
  plugins: [
    react(),
    tsconfigPaths(),
    toolboxSearchIndex(),
    publicSearchPages(),
    avatarChatPreview(),
    cutoutAssets(),
    releasePolicy(releaseModules, true, mediaCore)
  ],
  // 离线版图标组件没有任何网络加载实现，缺图标不会触发公共 API 请求。
  resolve: {
    alias: [
      ...(mediaCore
        ? [
            {
              find: /^@ffmpeg\/core\/wasm(?=\?|$)/,
              replacement: path.join(mediaCore.directory, 'ffmpeg-core.wasm')
            },
            {
              find: /^@ffmpeg\/core(?=\?|$)/,
              replacement: path.join(mediaCore.directory, 'ffmpeg-core.js')
            }
          ]
        : []),
      // 只把单图识别用到的两个 WASM 运行文件按锁定包版本作为静态资源发出。
      {
        find: /^@avatar-ort-wasm(?=\?|$)/,
        replacement: path.resolve('node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm')
      },
      {
        find: /^@avatar-ort-module(?=\?|$)/,
        replacement: path.resolve('node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs')
      },
      { find: /^@iconify\/react$/, replacement: '@iconify/react/offline' }
    ]
  },
  build: {
    copyPublicDir: false,
    reportCompressedSize: false,
    // 工作台只加载本机执行模块，不加载工具目录、分析脚本或第三方页面。
    rollupOptions: { input: ['index.html', 'file-runtime.html'] }
  },
  define: {
    'process.env': {},
    __APP_VERSION__: JSON.stringify(packageJson.version),
    __COMMIT_HASH__: JSON.stringify(commitHash),
    __MEDIA_CORE_SOURCE_URL__: JSON.stringify(mediaCore?.source.url ?? null),
    __DEFAULT_ZH_RESOURCES__: JSON.stringify(defaultZhResources),
    __DEFAULT_EN_RESOURCES__: JSON.stringify(defaultEnResources)
  },
  optimizeDeps: {
    // Worker 按需直接加载 WASM 模块，避免第一次选图时触发共享预构建缓存重载。
    // 这个 .mjs 取的是资源 URL；开发环境不能把它预打包成依赖模块。
    exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util', 'onnxruntime-web/wasm', '@avatar-ort-module?url']
  },
  test: {
    globals: true,
    environment: 'happy-dom',
    setupFiles: '.vitest/setup',
    include: ['**/*.test.{ts,tsx}']
  },
  worker: {
    format: 'es',
    plugins: () => [releasePolicy(releaseModules, false, mediaCore)]
  }
});

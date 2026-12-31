import { readFile, writeFile, mkdir, rm } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { addOcrAssets } from './ocr/assets.mjs'

const here = dirname(fileURLToPath(import.meta.url))
// 复用主仓库已有依赖缓存，不额外安装 node_modules
const fallbackRequire = createRequire(join(here, '../../../parallel-lines-tools/package.json'))
const localRequire = createRequire(join(here, '../package.json'))

function loadDep(name) {
  try {
    return localRequire(name)
  } catch {
    return fallbackRequire(name)
  }
}

function resolvePackage(name) {
  try {
    return localRequire.resolve(name)
  } catch {
    return fallbackRequire.resolve(name)
  }
}

const esbuild = loadDep('esbuild')
const JSZip = loadDep('jszip')

const dist = join(here, 'dist')
const manifestBytes = await readFile(join(here, 'manifest.json'))
const manifest = JSON.parse(manifestBytes.toString('utf8'))
// 按 Chromium 的公钥 ID 规则核对主站已登记的身份，防止换目录或重打包导致登录失效。
const extensionId = createHash('sha256').update(Buffer.from(manifest.key ?? '', 'base64'))
  .digest('hex').slice(0, 32).replace(/./g, digit => 'abcdefghijklmnop'[parseInt(digit, 16)])
if (extensionId !== 'klmnopgolehpcekjfcblindghjljjmhj') {
  throw new Error('Extension ID does not match the registered login callback')
}
const name = `pingx-ai-translate-${manifest.version}`
const dir = join(dist, name)

await rm(dir, { recursive: true, force: true })
await mkdir(dir, { recursive: true })

const zip = new JSZip()

async function add(target, bytes) {
  zip.file(target, bytes)
  const output = join(dir, target)
  await mkdir(dirname(output), { recursive: true })
  await writeFile(output, bytes)
}

// 静态资源
await add('manifest.json', manifestBytes)
await add('popup.html', await readFile(join(here, 'popup/popup.html')))
// MV3 弹窗不开放内联样式，直接打入本地 CSS 资产。
await add('popup.css', Buffer.concat([
  await readFile(join(here, 'shared/engine-tabs.css')),
  await readFile(join(here, 'popup/popup.css')),
]))
await add('LICENSE-UPSTREAM-MIT.txt', await readFile(join(here, 'LICENSE-UPSTREAM-MIT.txt')))
await add('icon.png', await readFile(join(here, '../public/pingx-icon-96.png')))
await add('ocr/offscreen.html', await readFile(join(here, 'ocr/offscreen.html')))
await addOcrAssets({ resolvePackage, cache: join(dist, 'ocr-model-cache'), add })

// 使用 esbuild 打包各入口：service worker 与 popup 为 ESM，content scripts 为 IIFE（MV3 要求）
const entries = [
  { in: 'background/worker.ts', out: 'worker.js', format: 'esm' },
  { in: 'popup/popup.ts', out: 'popup.js', format: 'esm' },
  { in: 'content/content-main.ts', out: 'content-main.js', format: 'iife' },
  { in: 'receiver.ts', out: 'receiver.js', format: 'iife' },
  { in: 'ocr/offscreen.ts', out: 'ocr/offscreen.js', format: 'esm' },
]

for (const entry of entries) {
  const result = await esbuild.build({
    entryPoints: [join(here, entry.in)],
    bundle: true,
    loader: { '.css': 'text' },
    write: false,
    format: entry.format,
    target: ['chrome106'],
    charset: 'utf8',
    legalComments: 'none',
    minify: false,
  })
  const output = result.outputFiles[0]
  if (!output) throw new Error(`Build produced no output for ${entry.in}`)
  await add(entry.out, Buffer.from(output.contents))
}

await writeFile(
  join(dist, `${name}.zip`),
  await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }),
)
console.log(`Built ${name} (${name}.zip)`)

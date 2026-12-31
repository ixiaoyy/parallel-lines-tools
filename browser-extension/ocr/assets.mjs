import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const models = JSON.parse(await readFile(new URL('./models.json', import.meta.url), 'utf8'))

/** 打包时备齐锁定版本的识别资源；运行中的扩展不请求外部脚本或模型。 */
export async function addOcrAssets({ resolvePackage, cache, add }) {
  const library = dirname(resolvePackage('tesseract.js/package.json'))
  const core = dirname(resolvePackage('tesseract.js-core/package.json'))
  for (const [name, file] of [
    ['tesseract.esm.min.js', join(library, 'dist/tesseract.esm.min.js')],
    ['worker.min.js', join(library, 'dist/worker.min.js')],
    ['worker.LICENSE.txt', join(library, 'dist/worker.min.js.LICENSE.txt')],
    ['tesseract.NOTICES.txt', join(library, 'dist/tesseract.min.js.LICENSE.txt')],
    ['tesseract.LICENSE.txt', join(library, 'LICENSE.md')],
    ['core.LICENSE.txt', join(core, 'LICENSE')],
    // 固定使用 LSTM，兼容 Tesseract 的 SIMD 和非 SIMD 路径。
    ['tesseract-core-lstm.wasm.js', join(core, 'tesseract-core-lstm.wasm.js')],
    ['tesseract-core-simd-lstm.wasm.js', join(core, 'tesseract-core-simd-lstm.wasm.js')],
  ]) {
    await add(`ocr/${name}`, await readFile(file))
  }

  const modelCache = join(cache, models.revision)
  for (const [asset, size] of Object.entries(models.files)) {
    let bytes
    try {
      bytes = await readFile(join(modelCache, asset))
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      throw new Error('OCR models missing: run browser-extension/ocr/prepare-models.ps1 before building.')
    }
    if (bytes.length !== size) throw new Error(`Incomplete OCR model asset: ${asset}`)
    await add(`ocr/models/${asset}`, bytes)
  }
  await add('ocr/SOURCES.txt', Buffer.from([
    'OCR runtime: Tesseract.js and Tesseract.js-core (versions from the tool repository lock file).',
    'https://github.com/naptha/tesseract.js',
    'https://github.com/naptha/tesseract.js-core',
    `Language data, Apache-2.0: https://github.com/tesseract-ocr/tessdata_fast/tree/${models.revision}`,
    '',
  ].join('\n')))
}

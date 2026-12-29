import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import ts from 'typescript'
import JSZip from 'jszip'

// 独立产物只包含明确列举的运行文件。不执行网站构建、安装、测试或发布钩子。
const here=dirname(fileURLToPath(import.meta.url))
const dist=join(here,'dist')
const zip=new JSZip()
const manifest=JSON.parse(await readFile(join(here,'manifest.json'),'utf8'))
const name='pingx-web-capture-'+manifest.version
const dir=join(dist,name)
await mkdir(dir,{recursive:true})

/** 只从同仓受控路径读取文件；可直接在浏览器加载目录版，也可解压 ZIP。 */
async function add(target,bytes) {
  zip.file(target,bytes)
  await writeFile(join(dir,target),bytes)
}
for(const asset of ['manifest.json','popup.html','popup.css','LICENSE-UPSTREAM-MIT.txt']) {
  await add(asset,await readFile(join(here,asset)))
}
await add('icon.png',await readFile(join(here,'../public/pingx-icon-96.png')))
for(const entry of ['popup','capture','worker','receiver','material']) {
  const input=await readFile(join(here,entry+'.ts'),'utf8')
  const result=ts.transpileModule(input,{
    fileName:entry+'.ts',reportDiagnostics:true,
    compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022,removeComments:true}
  })
  if(result.diagnostics?.length) throw new Error(ts.flattenDiagnosticMessageText(result.diagnostics[0].messageText,'\n'))
  await add(entry+'.js',result.outputText)
}
await writeFile(join(dist,name+'.zip'),await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}))
console.log(name+'.zip')

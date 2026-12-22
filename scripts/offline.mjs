// Build a self-contained, offline copy. All modules in this project use
// named ES exports, single-line relative imports and no cycles.
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Script } from 'node:vm'
const read=file=>readFileSync(new URL('../dist/'+file,import.meta.url),'utf8')
const modules=new Set(),code=['"use strict";const modules=Object.create(null);']
function include(file){
 if(modules.has(file))return
 modules.add(file)
 const names=[]
 const source=read(file).replace(/^import\s+(\{.*?\})\s+from\s+['"]\.\/([^'"]+)['"]\s*;?$/gm,(_,members,id)=>{
 include(id)
 return 'const '+members+'=modules["'+id+'"];'
 }).replace(/^export (const|function|let|class) ([\w$]+)/gm,(_,type,id)=>{
 names.push(id)
 return type+' '+id
 }).replace(/^export \{([^}]+)\}/gm,(_,members)=>{names.push(...members.split(','));return ''})
 code.push(`modules["${file}"]=(()=>{\n${source}\nreturn {${names.join(',')}}\n})();`)
}
include('app.mjs')
const js=code.join('\n').replaceAll('mark.svg','data:image/svg+xml;base64,'+Buffer.from(read('mark.svg')).toString('base64'))
new Script(js)
const page=read('index.html').replace(/<link rel="stylesheet" href="(.*?)">/g,(_,url)=>'<style>'+read(url)+'</style>')
 .replace('mark.svg','data:image/svg+xml;base64,'+Buffer.from(read('mark.svg')).toString('base64'))
 .replace(/<script type="module".*?<\/script>/,()=>'<script>'+js.replace(/<\/script/gi,'<\\/script')+'</script>')
writeFileSync(resolve(process.argv[2]||'Rainout-offline.html'),page)
console.log('Packaged',modules.size,'modules.')


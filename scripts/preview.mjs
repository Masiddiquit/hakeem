import {readFileSync,writeFileSync} from 'node:fs'
const read=p=>readFileSync(p,'utf8')
const css=read('public/styles.css').replace(/url\(['"]?\.\/assets\/([-a-zA-Z0-9]+\.(webp|woff))['"]?\)/g,(_,name,ext)=>{
 const type=ext==='woff'?'font/woff':'image/webp'
 return 'url(data:'+type+';base64,'+readFileSync('public/assets/'+name).toString('base64')+')'
})
const js=['public/time.js','public/ledger.js','public/bridge.js','public/icons.js','scripts/seed.txt','public/app.js'].map(f=>read(f).replaceAll('export ','').replace(/^import .+$/gm,'')).join('\n').replace('const preview = false','const preview=true')
const html=read('public/index.html')
  .replace(/<link rel="stylesheet" .+>/,()=>'<style>'+css+'</style>')
  .replace(/href="\.\/(favicon\.ico|apple-touch-icon\.png)"/g,(_,name)=>{
    const type=name.endsWith('.ico')?'image/x-icon':'image/png'
    return 'href="data:'+type+';base64,'+readFileSync('public/'+name).toString('base64')+'"'
  })
  .replace(/<script.*<\/script>/,()=>'<script>(()=>{\n'+js+'\n})()</script>')
writeFileSync('preview.html',html)

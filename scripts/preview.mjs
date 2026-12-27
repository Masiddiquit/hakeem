import {readFileSync,writeFileSync} from 'node:fs'
const read=p=>readFileSync(p,'utf8')
const js=read('public/time.js').replaceAll('export ','')+'\n'+read('scripts/seed.txt')+'\n'+read('public/app.js').replace(/^import .+\n/,'').replace('const preview = false','const preview=true')
writeFileSync('preview.html',read('public/index.html').replace(/<link .+>/,'<style>'+read('public/styles.css')+'</style>').replace(/<script.*<\/script>/,()=>'<script>(()=>{\n'+js+'\n})()</script>'))

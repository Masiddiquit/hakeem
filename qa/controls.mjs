// Run from repository root. No remote calls, real credentials or owner records.
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import remote from '../api/hermes.js'
import handler from '../api/records.js'
import {minute, empty, nextDate} from '../public/time.js'
const require=createRequire(import.meta.url)
const {JSDOM,CookieJar}=require('jsdom'), {PGlite}=require('@electric-sql/pglite')
const read=f=>readFileSync(f,'utf8')
const db=new PGlite()
const uid='11111111-1111-4111-8111-111111111111'
const other='22222222-2222-4222-8222-222222222222'
await db.exec(`create role anon;create role authenticated;create schema auth;
 create table auth.users(id uuid primary key);
 insert into auth.users values ('${uid}'),('${other}');
 alter table auth.users add column email text default 'owner@example.invalid';
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.test'),'')::uuid$$;
 grant usage on schema auth to authenticated;`)
await db.exec(read('supabase/migrations/001_private.sql'))
// Lock the database fixture to a morning in Eastern time for both services.
await db.exec(read('supabase/migrations/20261229011726_private_assistant_bridge.sql').replace("now() at time zone 'America/New_York'","timestamp '2026-12-28 07:00:00'"))
await db.exec(read('supabase/migrations/20261229013105_opt_in_task_lists.sql'))
await db.exec(read('supabase/migrations/20261229090800_smart_approval.sql').replaceAll("now() at time zone 'America/New_York'","coalesce(nullif(current_setting('app.clock',true),'')::timestamp,timestamp '2026-12-28 18:00:00')"))
await db.exec(read('supabase/migrations/20261230015000_automatic_bedtime.sql'))
await db.exec(read('supabase/migrations/20261230212000_city_memory.sql').replaceAll('clock_timestamp()', "timestamptz '2026-12-30 16:00:00-05'"))
await db.exec(read('supabase/migrations/20261231040000_persistent_task_lists.sql'))
await db.exec(read('supabase/migrations/20261231040500_smart_task_changes.sql'))
await db.exec(read('supabase/migrations/20261231041000_website_access.sql'))
await db.exec(read('supabase/migrations/20261231041500_browser_delegation.sql'))
await db.exec(read('supabase/migrations/20270102000100_recurring_tasks.sql'))
await db.exec(`insert into hakeem_owner values(true,'${uid}');
 set role authenticated; set app.test='${uid}';`)
let unavailable=false,jar=new CookieJar(),refresh='',rotations=0
const origin='https://example.invalid'
Object.assign(process.env,{SUPABASE_URL:origin,SUPABASE_PUBLISHABLE_KEY:'fixture',OWNER_UID:uid})
let password='initial-password',session='invite',failId='',pages=[],pending=0
const reply=(body,status=200)=>Response.json(body,{status})
const body=async id=>(await db.query('SELECT body FROM hakeem_records WHERE id=$1',[id])).rows[0]?.body
// Replace only the external auth and REST boundary. Execute writes under RLS.
globalThis.fetch=async(url,opts)=>{
 const {origin:host,pathname:path,searchParams:q}=new URL(url)
 assert.equal(host,origin)
 const x=opts.body&&JSON.parse(opts.body)
 if(path==='/auth/v1/token') {
   if(q.get('grant_type')==='refresh_token'){
      if(!refresh||x.refresh_token!==refresh)return reply({},400)
      rotations++
   }else if(x.password!==password||x.email!=='owner@example.invalid')return reply({},400)
   session=crypto.randomUUID()
   refresh=crypto.randomUUID()
   return reply({user:{id:uid},access_token:session,refresh_token:refresh,expires_in:60})
 }
 if(path==='/rest/v1/rpc/hakeem_city'||path==='/rest/v1/rpc/hakeem_bridge'||path==='/rest/v1/rpc/hakeem_shared_tasks'){
   const key=opts.headers['x-hakeem-key']||opts.headers['x-hakeem-browser']
   if(!key&&(!session||opts.headers.Authorization!=='Bearer '+session))return reply({},401)
   if(key)await db.exec("reset role;set role anon;set app.test=''")
   try{
     await db.query("select set_config('request.headers',$1,false)",[JSON.stringify({'x-hakeem-key':opts.headers['x-hakeem-key'],'x-hakeem-browser':opts.headers['x-hakeem-browser']})])
     const row=path.endsWith('hakeem_city')?await db.query('select public.hakeem_city($1,$2::jsonb) as val',[x.op,JSON.stringify(x.p)]):path.endsWith('shared_tasks')?await db.query('select public.hakeem_shared_tasks($1) as val',[x.list_name]):await db.query("select public.hakeem_bridge($1,$2::jsonb) as val",[x.op,JSON.stringify(x.p)])
     return reply(row.rows[0].val)
   }catch(e){console.log(e.message,e.where);throw e}
   finally{if(key)await db.exec(`reset role;set role authenticated;set app.test='${uid}'`)}
 }
 if(!session||opts.headers.Authorization!=='Bearer '+session)return reply({},401)
 if(path==='/auth/v1/user'){
    if(unavailable)return reply({},503)
    if(opts.method==='PUT')password=x.password
    return reply({id:uid,email:'owner@example.invalid'})
 }
 if(path==='/auth/v1/logout'){session='';refresh='';return reply({})}
 assert.equal(path,'/rest/v1/hakeem_records')
 if(!x){
   pages.push(+q.get('offset'))
   return reply((await db.query('SELECT id,body,revision FROM hakeem_records ORDER BY id LIMIT $1 OFFSET $2',[q.get('limit'),q.get('offset')])).rows)
 }
 if(x.id===failId)return reply({},502)
 try{
   const {rows}=opts.method==='PATCH'?
    await db.query('UPDATE hakeem_records SET body=$1,revision=$2 WHERE id=$3 AND revision=$4 RETURNING *',[x.body,x.revision,q.get('id').slice(3),q.get('revision').slice(3)]):
    await db.query('INSERT INTO hakeem_records(id,body,revision) VALUES ($1,$2,$3) RETURNING *',[x.id,x.body,x.revision])
   return reply(rows)
 }catch(e){if(e.code==='23505')return reply({},409);throw e}
}
const script=['time','ledger','task-details','bridge','icons','app'].map(n=>read('public/'+n+'.js').replaceAll('export ','').replace(/^import .+$/gm,'')).join('\n')
const date='2026-12-28', at=h=>date+'T'+h
let copied='',now=minute(at('18:00')), w,doc,blob,download,printed=0,popup='',dialogs=0
const routes=new Set(),forms=new Set(),faults=[]
function boot(hash='',demo=false){
 w?.close()
 w=new JSDOM(read('public/index.html'),{url:origin+'/'+hash,cookieJar:jar,runScripts:'outside-only'}).window
 doc=w.document
 w.addEventListener('error',e=>faults.push(e.message))
 w.matchMedia=()=>({matches:false})
 w.Date.now=()=>now*60000
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true}
 w.HTMLDialogElement.prototype.close=function(){this.open=false}
 w.print=()=>printed++
 w.open=()=>({document:{write:v=>popup=v,close(){}},focus(){},print:w.print})
 w.Blob=Blob
 w.URL.createObjectURL=b=>{blob=b;return 'blob:qa'}
 w.URL.revokeObjectURL=()=>{}
 w.HTMLAnchorElement.prototype.click=function(){download=this.download}
 doc.addEventListener('submit',e=>forms.add(e.target.getAttribute('id')),true)
 doc.addEventListener('click',e=>{
   const a=e.target.closest('[data-act]')?.dataset.act
   if(a)routes.add(a.split('|')[0])
   if(e.target.id==='file'){dialogs++;e.preventDefault()}
 },true)
 w.navigator.clipboard={writeText:async t=>{copied=t}}
 w.fetch=async(path,o)=>{
   if(path==='/mail-setup.txt')return new Response(read('public/mail-setup.txt'))
   pending++
   try{
     let status,response
     await handler({method:o.method,headers:{authorization:o.headers.Authorization,'x-hakeem-client':o.headers['X-Hakeem-Client'],cookie:jar.getCookieStringSync(origin)},query:Object.fromEntries(new URL(path,origin).searchParams),body:o.body&&JSON.parse(o.body)},
      {setHeader(name,v){
        if(name==='Set-Cookie')for(const cookie of v)jar.setCookieSync(cookie,origin)
      },status(s){status=s;return this},json(d){response=reply(d,status)}})
     return response
   }finally{pending--}
 }
 const client=demo?script.replace('const preview = false','const preview = true')+'\n'+read('scripts/seed.txt'):script
 w.eval('(()=>{'+client+'})()')
}
const $=q=>doc.querySelector(q),root=()=>$('#reauth[open]')||($('#modal').open?$('#modal'):$('#app'))
const text=()=>root().textContent
const settle=async()=>{do{await new Promise(r=>setImmediate(r))}while(pending);assert.deepEqual(faults,[])}
const click=async el=>{assert(el&&!el.disabled);el.click();await settle()}
const err=()=>$('#modal').open?$('#error').textContent:$('#toast').textContent
const act=async a=>{
 const b=root().querySelector('[data-act="'+a+'"]')
 assert(b,a+' missing · '+err()+' · '+text().slice(-140))
 await click(b)
}
const set=(k,v,event='input')=>{
 const el=root().querySelector('[name="'+k+'"]')
 assert(el,k);el.value=v;assert.equal(el.value,v,k)
 el.dispatchEvent(new w.Event(event,{bubbles:true}))
}
const submit=async(id,values={})=>{
 for(const [k,v] of Object.entries(values))set(k,v)
 const f=root().querySelector('form#'+id)
 assert(f,id+' missing '+err())
 // Model Chromium's named input access, which jsdom alone does not do.
 if(f.elements.namedItem('id'))Object.defineProperty(f,'id',{value:f.elements.namedItem('id'),configurable:true})
 await click(f.querySelector('button:not([type=button])')||root().querySelector('[form="'+id+'"]'))
}
const nav=n=>act('nav|'+n)
const approve=async()=>{await act('confirm');assert(!$('#modal').open,err())}
const radio=(name,v)=>click($('#activity input[name="'+name+'"][value="'+v+'"]'))
const totals=()=>Array.from(doc.querySelectorAll('#app .totals b'),b=>b.textContent)
const login=()=>submit('login',{email:'owner@example.invalid',password})
const dbDay=()=>body(date)
const pick=async date=>{await act('choose');await submit('choose',{date})}
const add=async(name,type,start,end)=>{
 await act('add');await radio('type',type)
 await submit('activity',{name,start:at(start),end:at(end)})
 await approve()
}
try{
 boot('#type=invite&access_token=invite');await settle()
 assert(!w.location.hash)
 await submit('activate',{password:'new-long-password',confirm:'wrong-password'})
 assert.match(err(),/must match/)
 await submit('activate',{password:'new-long-password',confirm:'new-long-password'})
 assert.equal(password,'new-long-password')
 await submit('login',{email:'owner@example.invalid',password:'incorrect'})
 assert.match(err(),/failed/)
 assert($('#login [name=remember]').checked)
 await login()
 assert($('#app .hero'),err())
 assert.equal(doc.cookie,'')
 assert.equal(jar.getCookiesSync(origin).length,2)
 boot();await settle()
 assert($('#app .hero'),'page reload should restore sign-in')
 unavailable=true
 boot();await settle()
 assert.match(text(),/Unable to reach/)
 assert(!$('#login'))
 unavailable=false
 await act('retrySession')
 assert($('#app .hero'),'temporary failures must preserve the session')
 // Recreate the browser cookie jar using only unexpired persistent cookies.
 const restart=()=>{
   const saved=jar.serializeSync()
   saved.cookies=saved.cookies.filter(c=>c.maxAge>0)
   jar=CookieJar.deserializeSync(saved)
   boot()
 }
 restart();await settle()
 assert($('#app .hero'),'restart should restore sign-in')
 if(process.env.IDLE_TEST==='1')await new Promise(resolve=>setTimeout(resolve,125000))
 session=''
 await nav('Settings');await act('reload')
 assert.equal(rotations,1)
 assert(!$('#reauth[open]'))
 await nav('Today')
 console.log('Persistent sign-in, restart, idle session renewal and cookie privacy passed')
 await act('profile');await submit('profileForm',{profile:'QA Owner'});await approve()
 assert.equal((await body('tasks')).profile,'QA Owner')
 await act('bounds');await act('boundNow|wake');assert.equal($('#bounds [name=wake]').value,at('18:00'))
 await act('boundClear|wake');assert.equal($('#bounds [name=wake]').value,'')
 await submit('bounds',{wake:at('10:00')});await approve()
 await nav('Timeline')
 await add('NY to Philly','Travel','10:00','18:00')
 await add('Pack','Work','11:00','14:00')
 await add('Personal call','Personal','13:45','14:00')
 await add('Delivery','Delivery','11:30','13:00')
 assert.deepEqual(totals(),['2h 45m','15m','8h','1h 30m','0m','8h'])
 await act('editBounds');await submit('bounds',{status:'Day off'});await approve()
 assert.deepEqual(totals(),['0m','15m','8h','1h 30m','0m','8h'])
 await act('markRange');await submit('dayRange',{from:nextDate(date),to:date,status:'Vacation'})
 await act('writeRange');assert.equal((await body(nextDate(date))).status,'Vacation')
 assert.equal((await dbDay()).items.length,4)
 await act('markRange');await submit('dayRange',{to:nextDate(date,2),status:'Working'})
 failId=nextDate(date);await act('writeRange');assert.match(text(),/1 dates confirmed/)
 failId='';await act('reload');assert.equal(await body(nextDate(date,2)),undefined)
 assert.equal((await dbDay()).status,'Working')
 console.log('Account, profile, wake, overlapping trip, away days and interrupted date range passed')
 await act('add');set('name','Draft');set('notes','New task notes')
 await act('fromEditor|category');await act('returnEditor')
 assert.equal($('#activity textarea').value,'New task notes')
 await act('fromEditor|category');await submit('editList',{label:'Admin'})
 assert.match(err(),/already in use/)
 await submit('editList',{label:'Airport',base:'Travel'});await act('confirm')
 assert.equal($('#activity input[name=type]:checked').value,'Travel')
 await act('fromEditor|type');await submit('editList',{label:'Train',base:'Travel'});await act('confirm')
 await act('fromEditor|status');await submit('editList',{label:'Arrived',base:'Completed'});await act('confirm')
 await click($('[data-clear=start]'));await click($('[data-now=start]'))
 await submit('activity',{start:at('17:00'),end:at('18:00')});await act('revise')
 assert.equal($('#activity textarea').value,'New task notes')
 await click($('[data-clear=end]'));await click($('[data-now=end]'))
 await click($('#modal button[form=activity]'));await approve()
 const item=(await dbDay()).items.at(-1)
 assert.equal(item.type,'Travel');assert.equal(item.category,'Airport')
 const labels=(await body('tasks')).lists
 await nav('Settings')
 for(const l of labels){
   await act('addLabel|'+l.kind+'|'+l.id)
   await submit('editList',{label:l.label+' updated'});await approve()
 }
 await nav('Timeline');assert.match(text(),/Airport updated/)
 for(const l of labels){
   await nav('Settings');await act('addLabel|'+l.kind+'|'+l.id)
   await act('removeLabel|'+l.kind+'|'+l.id);await approve()
 }
 await nav('Timeline');assert.match(text(),/Operations/)
 await act('edit|'+date+'|'+item.id);await act('delete|'+item.id);await act('cancel')
 assert.equal((await dbDay()).items.length,5)
 await act('edit|'+date+'|'+item.id);await act('delete|'+item.id);await approve()
 assert.equal((await dbDay()).items.length,4)
 await act('add');await radio('state','Pending')
 await submit('activity',{name:'Receipt submission'});await approve()
 const plan=(await dbDay()).items.at(-1)
 assert(!plan.start)
 await act('quickState|Start|'+plan.id);await submit('activity');await approve()
 now+=45
 await act('quickState|Hold|'+plan.id);await click($('[data-now=end]'))
 assert.equal($('#activity [name=state]:checked').value,'On Hold')
 await submit('activity');await approve()
 assert.equal((await dbDay()).items.at(-1).state,'On Hold')
 now+=15
 await act('quickState|Resume|'+plan.id);await submit('activity')
 await act('revise');assert(!$('#modal [data-act^="delete"]'))
 await submit('activity');await approve()
 const resumed=(await dbDay()).items.at(-1)
 assert.equal(resumed.resumedFrom,plan.id)
 now+=30
 await act('quickState|Finish|'+resumed.id);await submit('activity');await approve()
 assert.deepEqual(totals(),['4h','15m','8h','1h 30m','15m','9h 30m'])
 await click($('.track[data-act^="gap|"]'));await radio('type','Break')
 await submit('activity',{name:'Tea'});await approve()
 assert.equal(totals()[4],'0m')
 console.log('Nested labels, duplicate check, edits, deletion, pending, start, hold, resume, finish and gap passed')
 await nav('Tasks')
 await act('newTask');await submit('task',{name:'Pack orders',priority:'high',arrivalCity:'Philadelphia',category:'Shipping',dueTime:'14:00',due:date,notes:'Customer <A>'});await approve()
 const task=(await body('tasks')).tasks[0]
 assert.equal(task.priority,'high');assert.equal(task.category,'Shipping');assert.equal(task.arrivalCity,'Philadelphia');assert.equal(task.dueTime,'14:00')
 await act('taskDetail|'+task.id);await act('editTask|'+task.id)
 await submit('task',{due:nextDate(date)});await approve()
 assert.equal((await body('tasks')).tasks[0].due,nextDate(date));assert.match(text(),/Tomorrow/)
 await act('taskDetail|'+task.id);await act('startTask|'+task.id)
 assert.equal($('#activity textarea').value,task.notes)
 await submit('activity');await act('revise');await submit('activity');await approve()
 assert.equal((await dbDay()).items.at(-1).taskId,task.id)
 await nav('Tasks');await act('taskDetail|'+task.id);await act('day|'+date)
 now+=360
 session=''
 boot();await settle()
 assert.equal(rotations,2)
 assert.match(text(),/Pack orders/);assert.match(text(),/15h 30m/)
 await act('bounds');await act('boundNow|sleep')
 assert.equal($('#bounds [name=sleep]').value,'2026-12-29T01:30')
 await act('boundClear|sleep')
 await submit('bounds',{sleep:at('01:30')});await act('reviseBounds')
 assert.equal($('#bounds [name=sleep]').value,'2026-12-29T01:30')
 await submit('bounds')
 const stop=$('#close input').name
 set(stop,'2026-12-29T01:45');assert.match(err(),/outside/)
 await submit('close',{[stop]:'2026-12-29T01:00'})
 assert.equal((await dbDay()).items.at(-1).end,'2026-12-29T01:00')
 await nav('Tasks')
 for(const expected of [true,false]){
   await act('taskDetail|'+task.id);await act('toggle|'+task.id);await approve()
   assert.equal((await body('tasks')).tasks[0].done,expected)
 }
 await act('taskDetail|'+task.id);await act('postpone|'+task.id)
 await submit('postponeTask',{due:nextDate(date,4)});await approve()
 const deferred=(await body('tasks')).tasks.find(r=>r.id===task.id)
 assert.equal(deferred.due,nextDate(date,4));assert.equal(deferred.priority,'high');assert.equal(deferred.dueTime,'14:00')
 await act('taskDetail|'+task.id);await act('removeTask|'+task.id);await approve()
 assert.equal((await body('tasks')).tasks.length,0)
 await act('findNotes|receipt');assert.match(text(),/2 matching activities/)
 await nav('History');await submit('quick',{q:'orders',type:'Work'})
 assert.match(text(),/1 matching activities/)
 await submit('find',{from:'2026-12-29',to:'2026-12-29',state:'Completed',at:'00:30',until:'00:50'})
 assert.match(text(),/1 matching activities/)
 await act('matches');assert.match(await blob.text(),/Pack orders/);assert.doesNotMatch(await blob.text(),/Personal call/)
 await act('html');assert.match(await blob.text(),/Customer &lt;A&gt;/)
 await act('print')
 for(const n of [365,30,0])await act('range|'+n)
 assert.equal($('#find [name=from]').value,'')
 console.log('Task lifecycle, linked timer, overnight refresh, close day, filtered search and exports passed')
 await nav('Reports');await pick(date);await act('csv')
 assert.match(download,/2026-12-28.csv/);assert.match(await blob.text(),/"930","570","30","480","90","30"/)
 await act('html');assert.match(await blob.text(),/Pack orders/);await act('print')
 await act('backup');const backup=JSON.parse(await blob.text())
 assert.equal(backup.length,3)
 await nav('Timeline');await act('step|1');await act('step|-1')
 await act('choose');await act('cal|2026-11-28');set('year','2024','change');set('month','2','change')
 await act('pick|2024-02-29');assert.match(text(),/Feb 29/)
 await pick(date);await nav('Dashboard')
 assert.deepEqual(totals(),['9h 30m','30m','8h','1h 30m','30m','15h 30m'])
 await act('moveLedger|1');await act('moveLedger|-1')
 const chart=$('.splitChart button')
 chart.focus();assert.match($('#detailLine').textContent,/Dec 1,/);chart.blur()
 await act('inspect|'+date)
 await click($('.ledgerGrid tbody td'));assert.match(text(),/December 1,/)
 set('month','0','change');assert.match(text(),/Year ledger/)
 set('year','2025','change');assert.equal(totals()[5],'0m');await act('moveLedger|1')
 await act('inspect|2026-12-01');await act('periodExport|csv')
 assert.match(download,/2026.csv/);assert.match(await blob.text(),/NY to Philly/)
 await act('drill|2026-12-01');await act('periodExport|html')
 assert.match(download,/2026-12.html/);assert.match(await blob.text(),/15h 30m/)
 await act('periodExport|print');assert.equal(printed,3);assert.match(popup,/NY to Philly/)
 await nav('Settings')
 for(const t of ['Dark','Light','System']){
   await act('theme|'+t)
   assert.equal(doc.documentElement.dataset.theme,t==='Dark'?'dark':'light')
 }
 await act('mobile');assert(doc.body.classList.contains('phoneMode'))
 await act('menu');await nav('Inbox');await act('mobile');assert(!doc.body.classList.contains('phoneMode'))
 for(const section of ['Inbox','Assistant','Settings','Tasks']){
   await nav(section)
   for(const b of [...root().querySelectorAll('[data-act="connections"]')]){
     await click(b);assert.match(text(),/Not connected/);await act('cancel')
   }
 }
 await nav('Memory');await act('backup');assert.deepEqual(JSON.parse(await blob.text()),backup)
 console.log('Daily reports, calendar, leap day, monthly and annual ledger, theme, menu and connection panels passed')
 await nav('Import data');await act('upload');assert.equal(dialogs,1)
 async function loadFile(content){
   const file=$('#file')
   Object.defineProperty(file,'files',{value:[{size:content.length,text:async()=>content}],configurable:true})
   file.dispatchEvent(new w.Event('change',{bubbles:true}));await settle()
 }
 await loadFile('null');assert.match(err(),/JSON backup/)
 await loadFile(JSON.stringify(backup));assert.match(err(),/No missing days/)
 const restore='2026-11-25'
 await loadFile(JSON.stringify([...backup,{id:restore,body:empty(restore)}]))
 await act('restore|0');await approve()
 assert.match(text(),/Nov 25/);assert.equal((await body(restore)).date,restore)
 await act('bounds');await submit('bounds',{wake:restore+'T07:00'})
 await db.query("UPDATE hakeem_records SET revision=revision+1 WHERE id=$1",[restore])
 await act('confirm');assert.match(err(),/newer version/);assert(!(await body(restore)).wake)
 await act('cancel')
 for(let i=0;i<52;i++){
   const s=nextDate('2026-01-01',i)
   await db.query('insert into hakeem_records(id,body) values ($1,$2)',[s,empty(s)])
 }
 pages=[];await nav('Settings');await act('reload');assert.deepEqual(pages,[0,50])
 await act('logout');assert($('#login'));assert(!text().includes('QA Owner'))
 assert.equal(jar.getCookiesSync(origin).length,0)
 boot();await settle()
 assert($('#login'))
 $('#login [name=remember]').checked=false
 await login()
 assert.equal(jar.getCookiesSync(origin).length,2)
 boot();await settle();assert($('#app .hero'))
 restart();await settle();assert($('#login'))
 await login();await nav('Timeline');await pick(date)
 assert.equal(totals()[5],'15h 30m')
 // Verify individual shortcuts including duplicate targets in different panels.
 // Expected effects are independent of their data-act values.
 let checked=0
 const check=async (node,selector)=>{
   assert(node,selector)
   await click(node)
   assert($(selector),selector+' after '+node.textContent)
   checked++
 }
 for(const [name,destination] of Object.entries({
   Today:'#activity',Timeline:'#activity',History:'.page-Import',Dashboard:'.page-Timeline',
   Search:'.page-History',Reports:'.page-Timeline',Tasks:'#task',Assistant:'#modal[open]',
   Inbox:'.page-Settings',Memory:'.page-Search','Import data':'#file',Settings:'body.phoneMode'
 })){
   await nav(name)
   assert($('main.page-'+name.split(' ')[0]))
   await check($('.toolbar .cta'),destination)
   if($('#modal').open)await act('cancel')
   if(doc.body.classList.contains('phoneMode'))await act('mobile')
 }
 for(const [where,expected] of [
   ['.toolbar .flat:nth-child(1)','.page-Search'],['.toolbar .flat:nth-child(3)','.page-Tasks'],
   ['.mast button:first-child','#modal[open] nav'],['.mast button:last-child','.page-Tasks'],
   ['.bottom button:nth-child(3)','#task'],['.bottom button:nth-child(4)','.page-Assistant'],
   ['.bottom button:nth-child(3)','#activity'],['.bottom button:last-child','#modal[open] nav'],
   ['.bottom button:first-child','.page-Today'],['.bottom button:nth-child(2)','.page-History']
 ]){
   await check($(where),expected)
   if($('#modal').open)await act('cancel')
 }
 await nav('Timeline');await pick(date)
 for(const [action,sel] of [['editBounds','#bounds'],['markRange','#dayRange'],['choose','#choose']]){
   await check($('.dateTools [data-act="'+action+'"]'),sel);await act('cancel')
 }
 for(let i=1;i<=31;i++){
   const d='2026-12-'+String(i).padStart(2,'0')
   await act('choose')
   await check($('.cal [data-act="pick|'+d+'"]'),'.page-Timeline')
   assert.match($('.pick').textContent,new RegExp('Dec '+i+','))
 }
 await nav('Dashboard')
 for(let i=1;i<=31;i++){
   await check($('.splitChart button:nth-child('+i+')'),'.splitChart button:nth-child('+i+')[aria-pressed=true]')
   assert.match($('#detailLine').textContent,new RegExp('Dec '+i+','))
 }
 for(let i=1;i<=12;i++){
   set('month','0','change')
   await check($('.ledgerGrid tbody tr:nth-child('+i+') button'),'.weekPick')
   assert.equal($('#ledgerControls [name=month]').value,String(i))
 }
 await nav('Today');await act('add')
 for(const state of ['Completed','On Hold','In Progress','Cancelled','Pending']){
   await radio('state',state)
   assert.equal($('#activity [name=state]:checked').value,state)
   assert($('#stateHelp').textContent)
 }
 for(const type of ['Work','Personal','Break','Travel','Delivery']){
   await radio('type',type)
   assert.equal($('#activity [name=type]:checked').value,type)
 }
 await act('cancel')
 await nav('Timeline');await pick(date)
 for(const r of (await dbDay()).items){
   await check($('.track[data-act="edit|'+date+'|'+r.id+'"]'),'#activity')
   assert.equal($('#activity [name=name]').value,r.name)
   await act('cancel')
 }
 console.log(checked,'additional shortcut, calendar, drill-down and row checks passed')
 {
 const invoke=async(key,data)=>{
   let code,out
   await remote({method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:data},{
     setHeader(){},status(n){code=n;return this},json(d){out=d},end(){}
   })
   return [code,out]
 }
 const tool=async(key,name,args={})=>{
    const [code,data]=await invoke(key,{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})
    assert.equal(code,200,JSON.stringify(data))
    return JSON.parse(data.result.content[0].text)
 }
 await nav('Assistant')
 assert.match(text(),/Connect Hermes/)
 await act('linkService|hermes');await act('makeKey|hermes')
 const config=$('#pairValue').value, key=config.match(/hk_[a-f0-9]{64}/)[0]
 assert.match(config,/api\/hermes/)
 await act('copySetup');assert.equal(copied,config)
 await act('syncAgent')
 assert.equal((await invoke('hk_'+'0'.repeat(64),{}))[0],401)
 assert.equal((await invoke(key,{jsonrpc:'2.0',id:2,method:'initialize'}))[1].result.serverInfo.name,'hakeem')
 const advertised=(await invoke(key,{jsonrpc:'2.0',id:3,method:'tools/list'}))[1].result.tools
 assert.equal(advertised.length,13)
 const init=(await invoke(key,{jsonrpc:'2.0',id:4,method:'initialize'}))[1].result
 assert.match(init.instructions,/I reached Philly.*check_in FIRST/)
 for(const name of ['recent_day','record','propose'])assert.match(advertised.find(t=>t.name===name).description,/check_in first/)
 assert.match(advertised.find(t=>t.name==='record').description,/pending task means saved and incomplete/)
 assert.match(advertised.find(t=>t.name==='propose').description,/Review drafts ONLY/)
 assert.equal((await tool(key,'connection_check')).connected,true)
 await act('syncAgent')
 assert.match(text(),/Manage Hermes/)
 assert.doesNotMatch(text(),/Connect Hermes/)
 const single=await tool(key,'propose',{ref:'one-item',kind:'task',listName:'Setup',items:[{name:'Review <settings>'}]})
 await act('syncAgent')
 assert.match(text(),/Review <settings>/)
 assert.match(text(),/Setup · Add 1 task(?!s)/)
 await act('inspectDraft|'+single.id)
 await act('discardDraft|'+single.id);await act('rejectDraft|'+single.id)
 const before=await dbDay()
 const req={ref:'message-0001',kind:'task',name:'<test & proof>',due:date}
 const {id:receipt}=await tool(key,'propose',req)
 assert(receipt)
 assert.equal((await tool(key,'propose',req)).id,receipt)
 assert.equal((await tool(key,'propose',{...req,name:'replacement'})).conflict,true)
 assert.equal((await tool(key,'receipt',{id:receipt})).state,'pending')
 await act('syncAgent');assert.match(text(),/<test & proof>/)
 await act('inspectDraft|'+receipt);assert.match(text(),/Review Hermes draft/)
 await act('approveDraft|'+receipt)
 assert.equal((await tool(key,'receipt',{id:receipt})).state,'saved')
 assert.equal((await body('tasks')).tasks.filter(t=>t.name===req.name).length,1)
 assert.deepEqual(await dbDay(),before)
 const item=await tool(key,'propose',{ref:'message-0002',kind:'activity',type:'Personal',name:'Walk',date,start:at('11:00'),end:at('11:15')})
 await act('syncAgent');await act('inspectDraft|'+item.id)
 await db.query("update hakeem_records set revision=revision+1 where id=$1",[date])
 await act('approveDraft|'+item.id);assert.match(err(),/Records changed/)
 await act('cancel');await act('inspectDraft|'+item.id);await act('approveDraft|'+item.id)
 assert.equal((await dbDay()).items.at(-1).name,'Walk')
 const dup=await tool(key,'propose',{...req,ref:'message-0003'})
 await act('syncAgent');await act('inspectDraft|'+dup.id);assert.match(text(),/already matches/)
 await act('discardDraft|'+dup.id);await act('rejectDraft|'+dup.id)
 assert.equal((await tool(key,'receipt',{id:dup.id})).state,'discarded')
 const listName='Test <list>'
 const shared=async()=>tool(key,'shared_tasks',{listName})
 const checklist=await tool(key,'propose',{ref:'home-1',kind:'task',listName,items:['Book','Pen','Paper','Map','Bag'].map(name=>({name}))})
 const accept=async id=>{await act('syncAgent');await act('inspectDraft|'+id);await act('approveDraft|'+id)}
 await accept(checklist.id)
 assert.equal((await shared()).tasks.length,5)
 assert.deepEqual((await tool(key,'shared_tasks')).sharedLists,[listName])
 await nav('Tasks');await act('filterTasks|1')
 assert.match(text(),/5 left · 0 done/)
 await act('taskAccess');await act('cancel')
 assert.equal((await shared()).tasks.length,5)
 await act('taskAccess');await approve()
 assert.equal((await shared()).unavailable,true)
 await act('taskAccess');await approve()
 assert.deepEqual((await tool(key,'shared_tasks')).sharedLists,[listName])
 const rows=(await shared()).tasks
 assert.equal(rows.length,5)
 assert.deepEqual(Object.keys(rows[0]).sort(),['done','due','id','name'])
 const done=await tool(key,'propose',{ref:'home-2',kind:'task',listName,completeIds:[rows[1].id,rows[2].id]})
 assert(!(await shared()).tasks.some(t=>t.done))
 await nav('Assistant');await accept(done.id)
 assert.deepEqual((await shared()).tasks.filter(t=>!t.done).map(t=>t.name),['Book','Map','Bag'])
 await db.exec("set app.clock='2026-12-26 18:00:00'")
 const record=async x=>tool(key,'record',x)
 const lateDate='2026-12-26',t=clock=>lateDate+'T'+clock
 const dayRead=async()=>tool(key,'recent_day',{date:lateDate})
 const trip={kind:'activity',type:'Travel',reportedDeparture:t('14:00'),name:'To warehouse',date:lateDate,start:t('14:00'),end:t('16:00'),ref:'late-trip-1',revision:0}
 const direct=async (secret,op,p)=> (await globalThis.fetch(origin+'/rest/v1/rpc/hakeem_bridge',{
    headers:{'x-hakeem-key':secret},body:JSON.stringify({op,p})})).json()
 assert.equal(await direct(key,'smart',{enabled:true}),null)
 assert.equal(await direct(key,'undo',{}),null)
 const pendingTrip=await record(trip)
 assert.equal(pendingTrip.state,'pending')
 assert.equal(pendingTrip.cityUpdatedByThisAction,false)
 assert.match(pendingTrip.cityGuidance,/check_in FIRST/)
 assert.match((await dayRead()).cityGuidance,/Never infer wake/)
 await act('syncAgent');await act('inspectDraft|'+pendingTrip.id);await act('discardDraft|'+pendingTrip.id);await act('rejectDraft|'+pendingTrip.id)
 const toggle=async value=>{await act('linkService|hermes');await act('changeSmart|'+value)}
 const website=async value=>{await act('linkService|hermes');await act('changeWebsite|'+value)}
 assert.equal(await direct(key,'website_access',{enabled:true}),null)
 assert.equal(await direct(key,'website_read',{id:'tasks'}),null)
 await website('on')
 assert.ok(await direct(key,'website_read',{id:'tasks'}))
 await website('off')
 assert.equal(await direct(key,'website_read',{id:'tasks'}),null)
 await toggle('on')
 assert.equal((await tool(key,'connection_check')).smart,true)
 assert.equal((await dayRead()).revision,0)
 const backfill={...trip,ref:'late-trip-2'}
 const guessed={...trip,reportedDeparture:undefined,name:'Travel to Philadelphia',ref:'guessed-trip',start:t('14:56'),end:t('16:56')}
 const draftCount=async()=> (await db.query("select jsonb_array_length(public.hakeem_bridge('list','{}')->'drafts') n")).rows[0].n
 const countBefore=await draftCount()
 for(const method of ['record','propose']){
    for(const wakeBasis of [undefined,'inferred','morning_briefing']){
      const refused=await tool(key,method,{kind:'wake',date:lateDate,start:t('07:00'),ref:'unsupported-wake',revision:0,wakeBasis})
      assert.equal(refused.state,'not_saved')
    }
    for(const extra of [{},{reportedDeparture:t('13:00')},{reportedDurationMinutes:60},{reportedDurationMinutes:'120'}]){
      const denied=await tool(key,method,{...guessed,...extra})
      assert.equal(denied.state,'not_saved')
      assert.match(denied.guidance,/check_in/)
    }
 }
 assert.equal(await draftCount(),countBefore)
 assert.equal((await dayRead()).missing,true)
 const malformed=await direct(key,'record',{ref:'malformed',revision:0,draft:{...trip,notes:'',category:'Travel',state:'Completed',body:{profile:'overwrite'}}})
 assert.equal(malformed.state,'pending')
 assert.equal((await dayRead()).missing,true)
 await act('syncAgent');await act('inspectDraft|'+malformed.id);await act('discardDraft|'+malformed.id);await act('rejectDraft|'+malformed.id)
 const created=await record(backfill)
 assert.equal(created.state,'saved',JSON.stringify(created))
 assert.equal(created.cityUpdatedByThisAction,false)
 assert.equal((await record(backfill)).id,created.id)
 assert.equal((await record({...backfill,end:t('16:01')})).conflict,true)
 assert.equal((await dayRead()).items.length,1)
 assert.match((await dayRead()).summary,/missing/)
 const undo=async id=>{await act('syncAgent');await act('undoPreview|'+id);await act('undoSave|'+id)}
 await undo(created.id)
 assert.equal((await dayRead()).missing,true)
 assert.equal((await record(backfill)).state,'undone')
 const save=async data=>{
    const r=await record({revision:(await dayRead()).revision,date:lateDate,...data})
    assert.equal(r.state,'saved',JSON.stringify([data,r]))
    return r
 }
 await save({kind:'wake',wakeBasis:'owner_stated_when',start:t('08:00'),ref:'wake-up'})
 await save({kind:'activity',type:'Work',name:'Documentation',start:t('14:15'),end:t('15:15'),ref:'doc-update'})
 await save({kind:'activity',type:'Personal',name:'Personal call',start:t('15:00'),end:t('15:30'),ref:'personal-call'})
 const savedTrip=await save({...trip,reportedDeparture:undefined,reportedDurationMinutes:120,revision:3,ref:'late-trip-3'})
 const result=await dayRead()
 assert.match(result.summary,/Productive 45m · Personal & breaks 30m · Time travelled 2h/)
 assert.equal(result.items.at(-1).state,'Completed')
 for(const x of [{...trip,ref:'stale-retry'},{...trip,revision:4,name:'Another name',ref:'duplicate-trip'},
    {...trip,revision:4,start:t('07:00'),reportedDeparture:t('07:00'),ref:'outside-day'},
    {...trip,revision:4,date,start:at('20:00'),end:at('21:00'),reportedDeparture:at('20:00'),ref:'future-trip'}]){
   const blocked=await record(x)
   assert.equal(blocked.state,'pending')
   await act('syncAgent');await act('inspectDraft|'+blocked.id);await act('discardDraft|'+blocked.id);await act('rejectDraft|'+blocked.id)
 }
 assert.equal((await dayRead()).revision,4)
 await undo(savedTrip.id)
 assert.equal((await dayRead()).items.length,2)
 const start=await save({kind:'activity',type:'Travel',name:'Warehouse',start:t('14:00'),reportedDeparture:t('14:00'),ref:'open-trip'})
 await save({kind:'finish',end:t('16:00'),target:start.id,ref:'arrived-now'})
 assert.match((await dayRead()).summary,/Time travelled 2h/)
 await db.exec("set app.clock='2026-12-27 01:30:00'")
 const delivery=await save({kind:'activity',type:'Delivery',name:'Drop',start:t('15:40'),ref:'drop-start'})
 await save({kind:'hold',target:delivery.id,end:t('16:00'),ref:'drop-hold'})
 await save({kind:'resume',target:delivery.id,start:t('23:40'),ref:'drop-resume'})
 const closed=await save({kind:'sleep',end:'2026-12-27T01:00',ref:'night-close'})
 assert.equal(closed.bedtimeEmail,'review') // no mail connection yet
 assert.match((await dayRead()).summary,/Delivery 1h 40m/)
 const old=await record({...trip,revision:closed.revision,ref:'after-bed'})
 assert.equal(old.state,'pending')
 await act('syncAgent');await act('inspectDraft|'+old.id);await act('discardDraft|'+old.id);await act('rejectDraft|'+old.id)
 await undo(closed.id)
 assert.equal((await dayRead()).items.at(-1).state,'In Progress')
 await save({kind:'sleep',end:'2026-12-27T01:00',ref:'night-closed'})
 await db.exec("set app.clock='2026-12-28 18:00:00'")
 // An open task is a saved task. A review proposal has a separate lifecycle.
 const openTask={kind:'task',listName,name:'Check report integration',ref:'request-plain-task'}
 assert.match((await shared()).taskGuidance,/Use record/)
 const explicitDraft=await tool(key,'propose',{...openTask,ref:'review-only'})
 assert.equal(explicitDraft.state,'pending')
 assert.equal(explicitDraft.toolUsed,'propose')
 assert(!(await shared()).tasks.some(t=>t.name===openTask.name))
 await act('syncAgent');await act('inspectDraft|'+explicitDraft.id)
 await act('discardDraft|'+explicitDraft.id);await act('rejectDraft|'+explicitDraft.id)
 const savedOpen=await record(openTask)
 assert.equal(savedOpen.state,'saved')
 assert.equal((await record(openTask)).id,savedOpen.id)
 assert.deepEqual((await shared()).tasks.filter(t=>t.name===openTask.name),[{id:savedOpen.id,name:openTask.name,done:false,due:''}])
 await undo(savedOpen.id)
 assert(!(await shared()).tasks.some(t=>t.name===openTask.name))
 console.log('Shared list, single undated task, explicit draft, direct save, retry, readback and Undo passed')
 const taskGroup=await save({kind:'task',listName,items:[{name:'Review'},{name:'Shopping',due:date}],ref:'add-to-group'})
 const refreshed=await shared()
 const targetTask=refreshed.tasks.find(v=>v.name==='Review')
 assert.equal(targetTask.id,taskGroup.id+'-0')
 const complete=await save({kind:'task',listName,revision:refreshed.revision,completeIds:[targetTask.id],ref:'completed-one'})
 assert((await shared()).tasks.find(t=>t.id===targetTask.id).done)
 await act('syncAgent');await act('undoPreview|'+complete.id)
 await db.query("update hakeem_records set revision=revision+1 where id='tasks'")
 await act('undoSave|'+complete.id);assert.match(err(),/Records changed/)
 await act('cancel')
 await toggle('off')
 assert.equal((await tool(key,'connection_check')).smart,false)
 console.log('Late trip, exact retry, overlapping work, timers, overnight, task group and owner undo passed')
 await nav('Tasks');assert.match(text(),/4 left · 3 done/)
 await act('taskAccess');await approve()
 assert.equal((await shared()).unavailable,true)
 await nav('Assistant')
 console.log('Five-item list, explicit sharing, two selected completions, three remaining, revocation passed.')
 const recent=await tool(key,'recent_day',{date})
 assert(!JSON.stringify(recent).includes('Customer <A>'));assert(recent.items.length)
 await act('linkService|mail');await act('makeKey|mail')
 const mail=$('#pairValue').value
 await act('mailScript');assert.match($('#pairValue').value,/installHakeem/);assert(!$('#pairValue').value.includes(mail))
 await act('cancel')
 assert.equal(await direct(mail,'record',{ref:'wrong-key',draft:trip}),null)
 assert.equal((await invoke(mail,{op:'list'}))[0],403)
 assert((await invoke(mail,{op:'ready'}))[1].ok)
 await nav('Reports');await pick(date);await act('previewMail')
 assert.match(text(),/owner@example.invalid/);assert(!text().includes('Customer <A>'))
 await act('queueMail');assert.match(err(),/Queued/)
 await act('previewMail');assert.match(text(),/queued for pickup/);assert(!$('[data-act=queueMail]'))
 await act('cancel')
 const bedtime=(await invoke(mail,{op:'claim'}))[1]
 assert.equal(bedtime.id,'bedtime-'+date)
 assert(bedtime.message.includes('NY to Philly'))
 assert((await invoke(mail,{op:'sent',id:bedtime.id}))[1].ok)
 const morning=(await invoke(mail,{op:'claim'}))[1]
 assert.equal(morning.id,'morning-'+date)
 assert(morning.message.includes(req.name))
 assert((await invoke(mail,{op:'claim'}))[1].empty)
 await nav('Assistant')
 const report={ref:'requested-1',message:'Test report'}
 const emailReport=()=>tool(key,'email_report',report)
 assert((await emailReport()).unavailable)
 await toggle('on')
 assert((await emailReport()).unavailable)
 assert((await invoke(mail,{op:'ready',reports:true}))[1].ok)
 assert.equal((await tool(key,'connection_check')).reportReady,true)
 const queued=await emailReport()
 assert.equal(queued.state,'queued')
 assert.equal((await emailReport()).id,queued.id)
 assert((await invoke(mail,{op:'claim'}))[1].empty)
 const letter=(await invoke(mail,{op:'claim',reports:true}))[1]
 assert.deepEqual(letter,{id:'report-'+queued.id,message:report.message})
 assert((await invoke(mail,{op:'sent',id:letter.id}))[1].ok)
 assert.equal((await tool(key,'receipt',{id:queued.id})).state,'submitted')
 assert.equal((await tool(key,'email_report',{...report,ref:'requested-2'})).id,queued.id)
 assert((await invoke(mail,{op:'claim',reports:true}))[1].empty)
 // Test automatic delivery through the real RPC and mail handler, in memory only.
 const night='2026-12-23',end='2026-12-24T01:10'
 const close=async(ref,opts={})=>record({ref,kind:'sleep',date:night,end,revision:(await tool(key,'recent_day',{date:night})).revision,...opts})
 const pickup=async()=> (await invoke(mail,{op:'claim',reports:true}))[1]
 const discard=async id=>{await act('syncAgent');await act('inspectDraft|'+id);await act('discardDraft|'+id);await act('rejectDraft|'+id)}
 const noWake=await close('no-wake')
 assert.equal(noWake.state,'pending');assert((await pickup()).empty);await discard(noWake.id)
 const wakeResult=await record({kind:'wake',wakeBasis:'owner_woke_now',ref:'auto-wake',date:night,start:night+'T20:00',revision:0})
 assert.equal(wakeResult.state,'saved')
 const workResult=await record({kind:'activity',ref:'auto-work',type:'Work',date:night,name:'Evening shift',notes:'secret detail',start:night+'T23:10',revision:1})
 assert.equal(workResult.state,'saved')
 const stale=await close('stale-sleep',{revision:1})
 assert.equal(stale.state,'pending');assert((await pickup()).empty);await discard(stale.id)
 const skipped=await close('skip-email',{skipBedtimeEmail:true})
 assert.equal(skipped.bedtimeEmail,'review');assert((await pickup()).empty);await undo(skipped.id)
 const pending=await tool(key,'propose',{kind:'task',ref:'pending-errand',name:'Errand'})
 const held=await close('auto-held')
 assert.equal(held.bedtimeEmail,'review');assert((await pickup()).empty);await undo(held.id);await discard(pending.id)
 const back=await close('auto-undo')
 assert.equal(back.bedtimeEmail,'queued');await undo(back.id);assert((await pickup()).empty)
 const disabled=await close('auto-off')
 assert.equal(disabled.bedtimeEmail,'queued');await toggle('off');await toggle('on')
 assert((await pickup()).empty);await undo(disabled.id)
 // The sender can see undated shared items but no other undated list.
 await db.query("update hakeem_records set revision=revision+1,body=jsonb_set(body,'{sharedTaskLists}',$1::jsonb) where id='tasks'",[JSON.stringify([listName])])
 const nightClose=await close('auto-night')
 assert.equal(nightClose.bedtimeEmail,'queued')
 assert.equal((await close('auto-night')).id,nightClose.id)
 assert.equal(await direct(key,'claim',{}),null)
 assert.equal((await invoke(key,{op:'claim'}))[1].result,undefined)
 const summary=await pickup()
 assert.equal(summary.id,'bedtime-'+night)
 assert.deepEqual(Object.keys(summary).sort(),['id','message'])
 assert.match(summary.message,/Bedtime 1:10 AM on Dec 24, 2026/)
 assert.match(summary.message,/Productive after breaks · 2h/)
 assert.match(summary.message,/Evening shift/)
 assert.match(summary.message,/Open without a due date[\s\S]+Test <list> · Book/)
 assert.doesNotMatch(summary.message,/Review <settings>/)
 assert.doesNotMatch(summary.message,/secret detail|Customer <A>/)
 assert((await pickup()).empty)
 assert((await invoke(mail,{op:'sent',id:summary.id}))[1].ok)
 assert.equal((await close('auto-night')).bedtimeEmail,'submitted')
 assert((await pickup()).empty)
 console.log('Smart bedtime, pending review, opt-out, undo, overnight, mail isolation and retry passed')
 // Use different arrival dates from the timeline, as happens on a trip.
 const ny={city:'New York',ref:'city-ny',at:'2026-12-25T08:10'}
 const phl={city:'Philly',ref:'city-philly',at:'2026-12-26T09:20:00'}
 const arrival=x=>tool(key,'check_in',x)
 const cityTasks=scope=>tool(key,'city_tasks',{scope})
 assert.equal((await cityTasks()).city,null)
 assert.equal((await arrival(ny)).state,'saved')
 const dayBeforeArrival=await dayRead()
 const probe=await arrival({verifyOnly:true})
 assert.deepEqual(probe,{verification:'city-check-read-only-v1',city:'New York',changed:false})
 assert.match(await arrival({...phl,verifyOnly:true}),/Nothing saved/)
 assert.match(await arrival({...phl,verifyOnly:false}),/Nothing saved/)
 assert.equal((await cityTasks()).city,'New York')
 const afterArrival=await record({kind:'check_in',...phl})
 assert.equal(afterArrival.city,'Philadelphia')
 assert.equal(afterArrival.checkInConfirmed,true)
 assert.equal((await arrival(phl)).checkInConfirmed,true)
 assert.deepEqual(await dayRead(),dayBeforeArrival)
 // A new session must retrieve Philadelphia independently of the trip receipt.
 assert.equal((await invoke(key,{jsonrpc:'2.0',id:5,method:'initialize'}))[0],200)
 assert.equal((await cityTasks()).city,'Philadelphia')
 assert.equal((await arrival({...ny,ref:'earlier-ny'})).checkInConfirmed,false)
 assert.equal((await arrival(ny)).checkInConfirmed,false)
 assert.equal((await arrival({...ny,ref:'older-ny'})).state,'stale')
 assert.equal((await arrival(ny)).state,'replayed')
 assert.equal((await arrival({...ny,ref:'future-ny',at:'2098-06-01T01:00'})).state,undefined)
 assert.equal((await cityTasks()).city,'Philadelphia')
 assert.equal((await tool(key,'shared_tasks')).city,'Philadelphia')
 assert.equal((await cityTasks()).history,undefined)
 assert.equal((await db.query("select public.hakeem_city('city','{}') c")).rows[0].c.history.length,2)
 const rawCity=async secret=>(await globalThis.fetch(origin+'/rest/v1/rpc/hakeem_city',{
    headers:{'x-hakeem-key':secret},body:JSON.stringify({op:'city',p:{}})})).json()
 assert.equal(await rawCity(mail),null)
 assert.equal(await rawCity('hk_'+'e'.repeat(64)),null)
 const fixtures=['New York Home','Philadelphia Warehouse','General','Philly Private'].map((listName,i)=>({
   id:'fixture-'+i,name:'Example '+i,listName,notes:'Never in the reply',due:'',done:false
 }))
 const current=await body('tasks')
 await db.query("update hakeem_records set revision=revision+1,body=$1 where id='tasks'",[
   {...current,tasks:[...current.tasks,...fixtures],sharedTaskLists:fixtures.slice(0,3).map(t=>t.listName)}])
 const selected=await cityTasks()
 assert.deepEqual(selected.open.map(t=>t.name),['Example 1','Example 2'])
 assert(!JSON.stringify(selected).includes('Private')&&!JSON.stringify(selected).includes('Never in the reply'))
 assert.deepEqual((await cityTasks('New York')).open.map(t=>t.name),['Example 0'])
 assert.equal((await cityTasks()).city,'Philadelphia')
 await nav('Tasks')
 assert.match(text(),/Example 1/);assert.match(text(),/Example 2/);assert.doesNotMatch(text(),/Example 0/)
 await act('filterTasks|0');assert.match(text(),/Example 0/)
 await act('newList');await submit('taskListForm',{listName:'Philadelphia'});await approve()
 const lookupList=async listName=>tool(key,'shared_tasks',{listName})
 assert.deepEqual((await lookupList('Philadelphia')).tasks,[])
 await act('newTask');await submit('task',{name:'One local task'});await approve()
 const localRow=(await lookupList('Philadelphia')).tasks[0]
 const taskSnapshot=(await body('tasks')).tasks.filter(t=>t.id!==localRow.id)
 const moveOne=async name=>{
    await act('taskDetail|'+localRow.id);await act('moveTask|'+localRow.id)
    const value=[...$('#moveTaskForm select').options].find(o=>o.textContent.startsWith(name+' · ')).value
    await submit('moveTaskForm',{destination:value});await approve()
 }
 await moveOne('General')
 assert.deepEqual((await lookupList('Philadelphia')).tasks,[])
 assert.equal((await lookupList('General')).tasks.at(-1).id,localRow.id)
 await moveOne('Philadelphia')
 await act('taskDetail|'+localRow.id);await act('removeTask|'+localRow.id);await approve()
 assert.deepEqual((await body('tasks')).tasks,taskSnapshot)
 assert.deepEqual((await lookupList('Philadelphia')).tasks,[])
 await act('taskAccess');await approve()
 await act('newTask');await submit('task',{name:'Private follow-up'});await approve()
 assert.equal((await lookupList('Philadelphia')).unavailable,true)
 await act('taskAccess');await approve()
 assert.equal((await lookupList('Philadelphia')).tasks.length,1)
 await act('manageList');await submit('taskListForm',{listName:'Philly Errands'});await approve()
 assert.equal((await lookupList('Philadelphia')).unavailable,true)
 assert.equal((await lookupList('Philly Errands')).tasks.length,1)
 await act('manageList');await act('deleteList');await approve()
 assert.equal((await lookupList('Philly Errands')).unavailable,true)
 assert.equal((await body('tasks')).tasks.find(t=>t.name==='Private follow-up').listName,'')
 await act('newList');await click($('#taskListForm [name=share]'));await submit('taskListForm',{listName:'Private empty'});await approve()
 assert.equal((await lookupList('Private empty')).unavailable,true)
 await act('newList');await submit('taskListForm',{listName:'Philadelphia'});await approve()
 await act('newTask');assert.equal($('#task [name=listName]').value,'Philadelphia');await act('cancel')
 await act('theme|Dark');await act('mobile');await act('showCity');assert.match(text(),/Recent check-ins/)
 await act('cancel');await act('mobile');await act('theme|Light')
 await act('filterTasks|here');await act('showCity');assert.match(text(),/Recent check-ins/)
 await act('setCity|New York')
 assert.match(text(),/Example 0/);assert.doesNotMatch(text(),/Example 1/)
 assert.equal((await cityTasks()).city,'New York')
 const oldVersion=(await db.query("select public.hakeem_city('check_in','{\"version\":0,\"ref\":\"oldtab\",\"city\":\"Philadelphia\"}') c")).rows[0].c
 assert.equal(oldVersion.conflict,true)
 boot();await settle();assert.equal($('.cityStrip strong').textContent,'New York')
 await nav('Assistant')
 console.log('City memory, fresh session, local lists, private tasks, stale tabs and delayed check-ins passed')
 {
 const emptyReq={kind:'task',action:'create_list',name:'Errands',ref:'empty-list-a'}
 const emptyCreated=await record(emptyReq)
 assert.equal(emptyCreated.state,'saved',JSON.stringify(emptyCreated))
 assert.equal((await record(emptyReq)).id,emptyCreated.id)
 assert.deepEqual((await lookupList('Errands')).tasks,[])
 assert.equal((await record({kind:'task',listName:'New work',name:'Inspect order',notes:'Private',ref:'new-work-1'})).state,'saved')
 const work=await lookupList('New work')
 assert.equal(work.tasks[0].name,'Inspect order')
 assert.equal(work.tasks[0].notes,undefined)
 const updateRequest={action:'edit_task',listName:'New work',revision:work.revision,target:work.tasks[0].id,name:'Verify order',due:'2027-01-01',ref:'edit-work-1'}
 const manage=async args=>tool(key,'manage_tasks',{...args,reviewOnly:true})
 const queued=await manage(updateRequest)
 assert.equal(queued.state,'pending',JSON.stringify(queued))
 assert.equal((await lookupList('New work')).tasks[0].name,'Inspect order')
 await accept(queued.id)
 const editedList=await lookupList('New work')
 assert.equal(editedList.tasks[0].name,'Verify order')
 assert.equal(editedList.tasks[0].due,'2027-01-01')
 assert.match(await manage({...updateRequest,ref:'stale-work'}),/changed/)
 assert.match(await manage({...updateRequest,listName:'Philly Private',revision:editedList.revision,ref:'deny-private'}),/unavailable/)
 const renameReq=await manage({action:'rename_list',listName:'New work',destination:'Jobs',revision:editedList.revision,ref:'rename-work'})
 await accept(renameReq.id)
 const jobs=await lookupList('Jobs')
 const moveReq=await manage({action:'move_task',listName:'Jobs',revision:jobs.revision,target:work.tasks[0].id,destination:'Errands',ref:'move-entry'})
 await accept(moveReq.id)
 const moved=await lookupList('Errands')
 assert.equal(moved.tasks[0].id,work.tasks[0].id)
 const completed=await record({kind:'task',listName:'Errands',revision:moved.revision,completeIds:[work.tasks[0].id],ref:'finish-errand'})
 assert.equal(completed.state,'saved')
 const reopen=await manage({action:'reopen_task',listName:'Errands',revision:(await lookupList('Errands')).revision,target:work.tasks[0].id,ref:'reopen-entry'})
 await accept(reopen.id)
 assert.equal((await lookupList('Errands')).tasks[0].done,false)
 const deletion=await manage({action:'delete_task',listName:'Errands',revision:(await lookupList('Errands')).revision,target:work.tasks[0].id,ref:'remove-entry'})
 assert.equal((await lookupList('Errands')).tasks.length,1)
 await accept(deletion.id)
 assert.deepEqual((await lookupList('Errands')).tasks,[])
 assert.deepEqual((await lookupList('Jobs')).tasks,[])
 const removeList=await manage({action:'delete_list',listName:'Jobs',revision:(await lookupList('Jobs')).revision,ref:'remove-list'})
 await accept(removeList.id)
 assert.equal((await lookupList('Jobs')).unavailable,true)
 console.log('Empty lists, automatic sharing, owner reviews, private isolation and stale changes passed')
 }
 await website('on')
 assert.equal((await tool(key,'connection_check')).websiteAccess,true)
 const readSite=(view,args={})=>tool(key,'website_read',{view,...args})
 let siteRef=0
 const changeSite=(action,args)=>tool(key,'website_change',{action,explicitOwnerRequest:true,ref:'site-write-'+(++siteRef),...args})
 const revSite=async()=> (await readSite('tasks')).revision
 const savedSite=async (action,args)=>{const r=await changeSite(action,args);assert.equal(r.state,'saved',JSON.stringify(r));return r}
 assert.ok((await readSite('tasks')).taskListNames.includes('Philly Private'))
 assert.ok((await readSite('assistant')).saves)
 assert.ok((await readSite('dates')).dates.length)
 assert.equal((await lookupList('Philly Private')).unavailable,undefined)
 const siteDate='2025-04-30', period={from:siteDate,to:siteDate}
 await savedSite('day_status',{date:siteDate,revision:0,value:'Vacation'})
 assert.match(await changeSite('correct_wake',{date:siteDate,revision:1,value:siteDate+'T07:00',timeSource:'owner_stated'}),/existing time/)
 assert.match(await changeSite('day_status',{date:siteDate,revision:0,value:'Working'}),/revision/)
 await savedSite('add_activity',{date:siteDate,revision:1,changes:{name:'Checked',type:'Personal',state:'Pending',notes:'history test'}})
 const entry=(await readSite('day',{date:siteDate})).day.items[0]
 assert.equal((await readSite('search',{...period,q:'history test'})).matches.length,1)
 assert.match((await readSite('csv',period)).csv,/Vacation/)
 assert.equal((await readSite('report',period)).recordedDays,1)
 await savedSite('edit_activity',{date:siteDate,revision:2,target:entry.id,changes:{name:'Checked twice'}})
 const removed=await savedSite('delete_activity',{date:siteDate,revision:3,target:entry.id})
 assert.equal((await changeSite('undo_save',{target:removed.id})).state,'undone')
 assert.equal((await readSite('history',period)).days[0].body.items[0].name,'Checked twice')
 const originalProfile=(await readSite('settings')).profile
 await savedSite('profile',{revision:await revSite(),value:'QA tester'})
 assert.equal((await readSite('settings')).profile,'QA tester')
 await savedSite('profile',{revision:await revSite(),value:originalProfile})
 assert.equal((await readSite('settings')).profile,originalProfile)
 const sampleDay='2025-04-25'
 const backupDay={...empty(sampleDay),wake:sampleDay+'T09:00'}
 await savedSite('restore_day',{date:sampleDay,revision:0,backupDay})
 assert.deepEqual((await readSite('backup',{date:sampleDay})).body,backupDay)
 await savedSite('correct_wake',{date:sampleDay,revision:1,value:sampleDay+'T09:10',timeSource:'owner_stated'})
 assert.equal((await readSite('day',{date:sampleDay})).day.wake,sampleDay+'T09:10')
 assert.match((await readSite('html',period)).html,/Checked twice/)
 assert.equal(await direct(mail,'website_read',{id:'tasks'}),null)
 await savedSite('rename_list',{target:'Philly Private',value:'Temporary QA',revision:await revSite()})
 await savedSite('rename_list',{target:'Temporary QA',value:'Philly Private',revision:await revSite()})
 await savedSite('add_label',{revision:await revSite(),changes:{kind:'category',label:'QA category',base:'Work'}})
 const lab=(await readSite('settings')).lists.find(t=>t.label==='QA category')
 await savedSite('edit_label',{target:lab.id,revision:await revSite(),changes:{label:'QA new'}})
 await savedSite('delete_label',{target:lab.id,revision:await revSite()})
 await savedSite('add_task',{revision:await revSite(),changes:{name:'Unfiled example',notes:'notes'}})
 assert.ok((await tool(key,'city_tasks')).open.some(t=>t.name==='Unfiled example'))
 const row=(await readSite('tasks')).tasks.find(t=>t.name==='Unfiled example')
 await savedSite('edit_task',{revision:await revSite(),target:row.id,changes:{listName:'Errands',notes:'new notes'}})
 // One completion per occurrence, even after reopening. February clamps, March retains the 31st.
 await savedSite('edit_task',{revision:await revSite(),target:row.id,changes:{due:'2027-01-31',priority:'high',category:'Suppliers',arrivalCity:'New York',repeat:'monthly',dueTime:'09:00'}})
 const finishOccurrence=async (target,done=true)=>savedSite('edit_task',{revision:await revSite(),target,changes:{done}})
 const children=async target=>(await readSite('tasks')).tasks.filter(t=>t.previousOccurrence===target)
 await finishOccurrence(row.id)
 const [feb]=await children(row.id)
 assert.equal(feb.due,'2027-02-28');assert.equal(feb.priority,'high');assert.equal(feb.dueTime,'09:00');assert.equal(feb.done,false)
 await finishOccurrence(row.id,false);await finishOccurrence(row.id)
 assert.equal((await children(row.id)).length,1)
 await finishOccurrence(feb.id)
 const [mar]=await children(feb.id)
 assert.equal(mar.due,'2027-03-31')
 for(const target of [mar.id,feb.id])await savedSite('delete_task',{revision:await revSite(),target})
 await savedSite('edit_task',{revision:await revSite(),target:row.id,changes:{done:false,repeat:'',arrivalCity:'',dueTime:''}})
 for(const [repeat,due,dueTime,next,time] of [['daily','2027-03-13','02:30','2027-03-14','03:30'],['weekly','2027-11-01','09:00','2027-11-08','09:00']]){
   await savedSite('edit_task',{revision:await revSite(),target:row.id,changes:{due,dueTime,repeat,done:false}})
   await finishOccurrence(row.id)
   const [child]=await children(row.id)
   assert.equal(child.due,next);assert.equal(child.dueTime,time)
   if(repeat==='daily'){
     await finishOccurrence(child.id)
     const [grand]=await children(child.id)
     assert.equal(grand.dueTime,'02:30');assert.equal(grand.due,'2027-03-15')
     await savedSite('delete_task',{revision:await revSite(),target:grand.id})
   }
   await savedSite('delete_task',{revision:await revSite(),target:child.id})
 }
 await savedSite('edit_task',{revision:await revSite(),target:row.id,changes:{done:false,repeat:'',arrivalCity:'',dueTime:''}})
 console.log('Task priority, category, Eastern time, arrival, repeat rollover and duplicate prevention passed')
 const smartChange=async(action,extra={})=>{
    const r=await tool(key,'manage_tasks',{listName:'Errands',action,revision:await revSite(),ref:'smart-manage-'+(++siteRef),...extra})
    assert.equal(r.state,'saved',JSON.stringify(r))
 }
 await smartChange('edit_task',{target:row.id,name:'Renamed'})
 await smartChange('delete_task',{target:row.id})
 await smartChange('rename_list',{destination:'Reminders'})
 await smartChange('delete_list',{listName:'Reminders'})
 assert.ok(!(await readSite('tasks')).taskListNames.includes('Reminders'))
 await nav('Tasks')
 await act('newList');assert.equal($('#taskListForm [name=share]'),null);await act('cancel')
 await nav('Assistant')
 console.log('Full website delegation, direct task changes, search, reports, corrections, revision conflicts and undo passed')
 const agentUrl=(await tool(key,'website_browser')).url
 assert.equal(agentUrl,'/?hermes=1')
 boot('?hermes=1');await settle()
 assert.ok($('#agentChallenge'),text().slice(0,140))
 await click($('#openAgent'));assert.match(text(),/Waiting for the paired/)
 const challenge=$('#agentChallenge').textContent
 assert.equal(await direct(mail,'browser_link',{challenge}),null)
 assert.equal((await tool(key,'website_browser',{challenge})).linked,true)
 await click($('#openAgent'))
 await nav('Tasks');await act('newList');await submit('taskListForm',{listName:'Browser only'});await approve()
 assert.ok((await readSite('tasks')).taskListNames.includes('Browser only'))
 await nav('Assistant');await act('linkService|hermes');assert.ok($('[data-act="makeKey|hermes"]'))

 const browserCookie=jar.getCookieStringSync(origin).split('; ').find(x=>x.startsWith('__Host-hakeem-agent=')).split('=')[1]
 const probeBrowser=async()=> (await globalThis.fetch(origin+'/rest/v1/rpc/hakeem_bridge',{headers:{'x-hakeem-browser':browserCookie},body:JSON.stringify({op:'browser_session',p:{}})})).json()
 assert.ok((await probeBrowser()).signedIn)
 boot();await settle();await nav('Assistant')
 await website('off')
 assert.equal(await probeBrowser(),null)
 await website('on')
 assert.equal(await probeBrowser(),null)
 console.log('Browser pairing, UI create/readback, session isolation and immediate revocation passed')
 const extra=await tool(key,'email_report',{ref:'extra-report',message:'Different report'})
 assert.equal(extra.state,'queued')
 await toggle('off')
 assert.ok((await changeSite('profile',{revision:await revSite(),value:'Should not write'})).blocked)
 assert.equal((await readSite('settings')).profile,originalProfile)
 assert.match(await arrival({...ny,ref:'unapproved'}),/Smart approval is off/)
 assert.match(await record({kind:'check_in',...phl,ref:'manual-only'}),/Smart approval is off/)
 assert.equal((await tool(key,'receipt',{id:extra.id})).state,'cancelled')
 await toggle('on')
 await act('linkService|hermes');await act('makeKey|hermes')
 const replacement=$('#pairValue').value.match(/hk_[a-f0-9]{64}/)[0]
 assert.equal((await tool(replacement,'connection_check')).smart,false)
 assert.equal((await tool(replacement,'connection_check')).websiteAccess,false)
 assert.equal((await invoke(key,{}))[0],401)
 await act('syncAgent')
 await nav('Assistant');await act('linkService|hermes');await act('stopKey|hermes');await act('revokeKey|hermes')
 assert.equal((await invoke(key,{}))[0],401)
 assert.equal((await invoke(replacement,{}))[0],401)
 console.log('MCP pairing, scope, retries, escaped content, stale approval, duplicate review, revocation and private report queue passed')
 }
 session='';refresh=''
 await nav('Settings');await act('reload');assert.match(text(),/Session expired/)
 await act('dismissRenew')
 await act('profile');await submit('profileForm',{profile:'Renewed'})
 await act('confirm');assert.match(text(),/Session expired/)
 await submit('renew',{email:'owner@example.invalid',password:'invalid'})
 assert.match(text(),/failed/)
 await submit('renew',{email:'owner@example.invalid',password})
 assert.equal((await body('tasks')).profile,'QA Owner')
 await approve();assert.equal((await body('tasks')).profile,'Renewed')
 await db.exec(`set app.test='${other}'`)
 assert.equal((await db.query("select public.hakeem_city('city','{}') c")).rows[0].c,null)
 assert.equal(await dbDay(),undefined)
 await assert.rejects(db.exec("INSERT INTO hakeem_records(id,body) VALUES ('tasks','[]')"),/row-level security/)
 await assert.rejects(db.exec("UPDATE hakeem_owner SET uid=auth.uid()"),/permission denied/)
 await db.exec('reset role; set role anon')
 await assert.rejects(db.exec('select * from hakeem_private.city_events'),/permission denied/)
 await assert.rejects(db.exec('select * from hakeem_records'),/permission denied/)
 console.log('Backup, missing-day restore, conflict, pagination, logout, expiration and database isolation passed')
 console.log(routes.size,'owner action names and',forms.size,'owner forms')
 boot('',true)
 await nav('Assistant');await act('batch')
 await click($('.draft input'));assert.match(text(),/2 of 3/)
 await act('selectDrafts');await act('editDraft|1');await submit('draftEdit',{name:'Updated sample'})
 await act('applyDrafts');assert.match(text(),/Updated sample/)
 const demo=['reset']
 const cases=[...script.matchAll(/case '([^']+)'\s*:/g)].map(m=>m[1])
 assert.deepEqual(cases.filter(k=>!demo.includes(k)&&!routes.has(k)&&!forms.has(k)),[])
 console.log(routes.size,'action names and',forms.size,'form IDs exercised')
}finally{w?.close();await db.close()}

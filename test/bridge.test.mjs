import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import {namedLists,withTasks,newList,changeList,proposal,cleanDraft,bedtimeText,morningText,timeSummary} from '../public/bridge.js'
import {empty,minute,totals} from '../public/time.js'
import remote from '../api/hermes.js'

const date='2026-12-27',at=t=>date+'T'+t
const plan=(d,x,id='r1')=>proposal({date,...x},id,d,{lists:[],tasks:[]},minute(at('18:00'))).body
test('One trip and an overlapping work interval survive personal time, overnight close and away credit',()=>{
 let d=plan(empty(date),{kind:'wake',start:at('11:09')})
 for(const [id,type,start,end] of [['trip','Travel','11:09','23:09'],['doc','Work','12:12','15:16'],['call','Personal','15:15','15:30']])
   d=plan(d,{kind:'activity',type,name:id,start:at(start),end:at(end),notes:'secret note'},id)
 d=plan(d,{kind:'sleep',end:at('23:09')})
 assert.deepEqual(totals(d).values,[183,15,720,0,0])
 for(const status of ['Vacation','Day off'])assert.deepEqual(totals({...d,status}).values,[0,15,720,0,0])
 const text=bedtimeText(d,[],null)
 assert(text.includes('12h')&&text.includes('3h 3m')&&!text.includes('secret note'))
 assert.throws(()=>plan(d,{kind:'sleep',end:at('23:10')}))
})
test('Hold and resume only the selected timer, approve sleep after midnight',()=>{
 let d=plan(empty(date),{kind:'wake',start:at('20:00')})
 d=plan(d,{kind:'activity',name:'Trip',type:'Travel',start:at('20:00')},'trip')
 d=plan(d,{kind:'activity',name:'Call',type:'Work',start:at('23:00')},'call')
 d=plan(d,{kind:'hold',target:'call',end:at('23:30')})
 assert.equal(d.items[0].state,'In Progress')
 d=plan(d,{kind:'resume',target:'call',start:at('23:45')},'second')
 const now=minute('2026-12-28T01:00')
 assert.deepEqual(totals(d,now).values,[105,0,300,0,0])
 d=plan(d,{kind:'finish',target:'second',end:'2026-12-28T01:00'})
 d=plan(d,{kind:'sleep',end:'2026-12-28T04:00'})
 assert.deepEqual(totals(d).values,[105,0,480,0,0])
 assert.equal(d.items[1].state,'On Hold')
})
test('Reject malformed drafts, unknown categories, and unsigned MCP requests',async()=>{
 assert.throws(()=>cleanDraft({kind:'task',name:'Test',due:'2026-02-31'}))
 assert.throws(()=>cleanDraft({kind:'activity',type:'Work',name:'x',date,start:at('11:00'),end:at('10:00')}))
 assert.throws(()=>plan(empty(date),{kind:'activity',type:'Work',name:'x',start:at('11:00'),category:'Unknown'}))
 assert.match(timeSummary(empty(date)),/missing/)
 const status=(method,headers)=>remote({method,headers},{setHeader(){},status(code){return {json:()=>code}}})
 assert.equal(await status('GET',{}),405)
 assert.equal(await status('POST',{'content-type':'application/json'}),401)
 assert.equal(await status('POST',{'content-type':'application/json',origin:'https://example.invalid'}),403)
})
test('Morning distinguishes missing recap, empty schedule, overdue and due',()=>{
 const day={id:'morning-2026-12-28',tasks:[]}
 assert.match(morningText(day),/No tasks scheduled today.[\s\S]*No day saved/)
 assert.match(morningText({...day,tasks:[{due:date,name:'Call'},{due:'2026-12-28',name:'Pack'}]}),/Overdue.*Call\nToday.*Pack/)
})
test('Google sender uses the owner only, one trigger, approved mail, no early dispatch and no duplicate pickup',()=>{
 const site='https://tracker.example.invalid',owner='owner@example.invalid'
 const code=readFileSync('public/mail-setup.txt','utf8').replace('__HAKEEM_SITE__',JSON.stringify(site)).replace('__HAKEEM_EMAIL__',JSON.stringify(owner))
 const keys=[],sent=[],triggers=[],requests=[]
 let who='elsewhere@example.invalid',clock='0659'
 const env={
  Session:{getEffectiveUser:()=>({getEmail:()=>who})},PropertiesService:{getScriptProperties:()=>({getProperty:()=> 'hk_'+'f'.repeat(64)})},
  Utilities:{formatDate:(_,zone)=>{assert.equal(zone,'America/New_York');return clock}},
  MailApp:{getRemainingDailyQuota:()=>50,sendEmail:(...a)=>sent.push(a)},
  ScriptApp:{getProjectTriggers:()=>triggers,newTrigger:name=>({timeBased:()=>({everyMinutes:n=>({create:()=>{assert.equal(n,1);triggers.push({getHandlerFunction:()=>name})}})})}),deleteTrigger:t=>triggers.splice(triggers.indexOf(t),1)},
  LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
  UrlFetchApp:{fetch:(url,opts)=>{
   assert.equal(url,site+'/api/hermes');assert(!opts.followRedirects)
   const {op,reports}=JSON.parse(opts.payload);assert.equal(reports,true);requests.push(op)
   // The server only makes a morning briefing available from 7 AM Eastern.
   const early=keys[0]?.id.startsWith('morning-') && clock<'0700'
   const result=op==='claim' ? (early ? {empty:true} : keys.shift() || {empty:true}) : {ok:true}
   return {getResponseCode:()=>200,getContentText:()=>JSON.stringify(result)}
  }}
 }
 vm.runInNewContext(code,env)
 assert.throws(()=>env.installHakeem())
 who=owner;env.installHakeem();env.installHakeem()
 assert.equal(triggers.length,1)
 keys.push({id:'morning-'+date,message:'No tasks scheduled today.'})
 env.hakeemTick();assert.equal(sent.length,0);assert.equal(requests.at(-1),'claim')
 clock='0700';env.hakeemTick();env.hakeemTick()
 assert.deepEqual(sent,[[owner,'Hakeem | Morning briefing | '+date,'No tasks scheduled today.']])
 assert.equal(requests.filter(x=>x==='sent').length,1)
 clock='1523'
 keys.push({id:'report-11111111-1111-4111-8111-111111111111',message:'Research findings'})
 env.hakeemTick()
 assert.deepEqual(sent.at(-1),[owner,'Hakeem | Requested report','Research findings'])
 assert.deepEqual(requests.slice(-3),['claim','sent','claim'])
 // An empty queue costs one request per tick, including outside the morning window.
 requests.length=0
 for (let m=0;m<1440;m++){
  clock=String(Math.floor(m/60)*100+m%60).padStart(4,'0')
  env.hakeemTick()
 }
 assert.equal(requests.length,1440)
 assert.ok(requests.every(op=>op==='claim'))
 assert.equal(sent.length,2)
 env.stopHakeem();assert.equal(triggers.length,0)
})
test('Named lists default to shared and match stable task IDs after reordering',()=>{
 const listName='Home',kind='task',now=minute(at('18:00'))
 const make=(x,s={tasks:[]})=>proposal({kind,listName,...x},'group',null,s,now)
 const {body,line}=make({items:[{name:'A'},{name:'B',due:date},{name:'C'}]})
 assert.match(line,/Shared list/)
 const x={completeIds:['group-1','group-2']}
 assert.deepEqual(body.sharedTaskLists,[listName])
 const original=body.tasks
 const shared={tasks:[original[2],original[0],original[1]],sharedTaskLists:[listName]}
 const updated=make(x,shared).body
 assert.deepEqual(updated.tasks.filter(t=>!t.done).map(t=>t.name),['A'])
 assert.deepEqual(updated.tasks.find(t=>t.name==='B').due,date)
 assert(original.every(t=>!t.done))
 assert.throws(()=>make(x,updated))
 assert.throws(()=>make(x,{...shared,sharedTaskLists:[]}))
 assert.throws(()=>make(x,{...shared,tasks:shared.tasks.slice(1)}))
 assert.throws(()=>make(x,{...shared,tasks:shared.tasks.map(t=>t.name==='C'?{...t,listName:'Other'}:t)}))
 for(const invalid of [{completeIds:[]},{completeIds:['group-1','group-1']},{items:[{name:'A'}],...x},{items:[{name:'A'},{name:' a '}]},{items:[{name:'B',due:'2027-02-29'}]}])assert.throws(()=>make(invalid,shared))
})

test('Late warehouse trip keeps the times reported, including when wake is added later',()=>{
 let day=plan(empty(date),{kind:'activity',name:'Warehouse trip',type:'Travel',start:at('14:00'),end:at('16:00')},'trip')
 assert.equal(day.items[0].state,'Completed')
 assert.equal(day.wake,'')
 day=plan(day,{kind:'wake',start:at('09:00')})
 day=plan(day,{kind:'activity',name:'Call',type:'Work',start:at('15:00'),end:at('15:20')},'work')
 const summary=totals(day,minute(at('18:00')))
 assert.deepEqual(summary.values,[20,0,120,0,420])
 assert.equal(summary.awake,540)
 assert.equal(day.items[0].end,at('16:00'))
})

test('Daily recap displays net time, elapsed sessions, shared undated tasks and readable Eastern dates',()=>{
 let d=plan(empty(date),{kind:'wake',start:at('11:00')})
 d=plan(d,{kind:'activity',type:'Work',name:'Focus',start:at('12:00'),end:at('14:00')},'work')
 d=plan(d,{kind:'activity',type:'Personal',name:'Lunch',start:at('13:00'),end:at('13:15')},'break')
 d=plan(d,{kind:'sleep',end:at('20:44')})
 const msg=bedtimeText(d,[{name:'Pack',listName:'Home',due:''},{name:'Hidden',listName:'Private',due:''},
  {name:'Call',due:'2026-12-28'},{name:'Later',due:'2026-12-29'},{name:'Read',done:true,completedOn:date}],null,['Home'])
 for(const line of ['Wake 11:00 AM','Bedtime 8:44 PM','Awake 9h 44m','Productive after breaks · 1h 45m',
  '12:00 PM – 2:00 PM · 2h elapsed','Buffer · 7h 44m','Home · Pack','Call','Read'])assert(msg.includes(line))
 assert.doesNotMatch(msg,/Hidden|Later|T\d\d:/)
 assert.match(bedtimeText({...d,sleep:'2026-12-28T01:00'},[],null),/1:00 AM on Dec 28, 2026/)
})

test('City views isolate visits, keep general work visible and flag deadlines elsewhere',async()=>{
 const {citySelection,taskPlace}=await import('../public/bridge.js')
 const day='2026-12-31', rows=[
   ['New York Home',''],['Philadelphia Warehouse',''],['Philly','2027-01-01'],
   ['General',''],['',''],['Unrelated',''],['Philadelphia','2027-01-02'],['NYC','',true]
 ].map(([listName,due,done=false],id)=>({id,listName,due,done}))
 const selected=(scope,city='New York')=>citySelection(rows,city,scope,day)
 const ids=rows=>rows.map(r=>r.id)
 assert.equal(taskPlace('New Yorker'),'Other')
 assert.equal(taskPlace('Philly — work'),'Philadelphia')
 assert.deepEqual(ids(selected('here').tasks),[0,3,4])
 assert.deepEqual(ids(selected('here').deadlines),[2])
 assert.deepEqual(ids(selected('local').tasks),[0])
 assert.deepEqual(ids(selected('Philadelphia').tasks),[2,6,1])
 assert.deepEqual(ids(selected('here','Philadelphia').tasks),[2,6,1,3,4])
 assert.deepEqual(ids(selected('here',null).tasks),[3,4])
 assert.equal(selected('all').tasks.length,7)
})

test('Empty lists persist, private lists stay private and old settings survive',()=>{
 const old={tasks:[{listName:'Private',name:'Hidden'}],lists:[{kind:'category'}],profile:'Owner',sharedTaskLists:[]}
 const known=withTasks(old,[])
 assert.deepEqual(namedLists(known),['Private'])
 const setup=newList(known,'Archive')
 assert.deepEqual(setup.sharedTaskLists,['Archive'])
 assert.throws(()=>newList(setup,'archive'))
 assert.throws(()=>newList(setup,' '))
 assert.throws(()=>changeList(setup,'Archive','Private'))
 const updated=withTasks(setup,[{listName:'Private'},{listName:'Next'},{listName:''}])
 assert.deepEqual(updated.sharedTaskLists,['Archive','Next'])
 assert.deepEqual(updated.lists,old.lists)
 assert.equal(updated.profile,old.profile)
 assert.deepEqual(changeList(updated,'Private','Hidden').sharedTaskLists,updated.sharedTaskLists)
})
test('Owner review checks revision and exact list membership, preserves task data and unfiles on list deletion',()=>{
 const item={id:'abc',name:'Call',listName:'Home',due:'2027-01-01',done:true,completedOn:date,notes:'secret'}
 const state={tasks:[item],sharedTaskLists:['Home','Office']}
 const run=(action,fields={},s=state)=>proposal({kind:'task',action,listName:'Home',revision:2,...fields},'draft',null,s,0,2)
 const reopened=run('reopen_task',{target:'abc'}).body.tasks[0]
 assert.equal(reopened.done,false)
 assert.equal(reopened.completedOn,undefined)
 const moved=run('move_task',{target:'abc',destination:'Office'})
 assert.deepEqual(moved.body.tasks[0],{...item,listName:'Office'})
 assert(!moved.line.includes('secret'))
 const edit=run('edit_task',{target:'abc',due:''}).body.tasks[0]
 assert.deepEqual(edit,{...item,due:''})
 assert.throws(()=>run('edit_task',{target:'abc',due:'2027-02-30'}))
 assert.throws(()=>run('delete_task',{target:'abc',revision:1}))
 assert.throws(()=>run('delete_task',{target:'abc',listName:'Office'}))
 assert.throws(()=>run('delete_list',{target:'abc'}))
 assert.throws(()=>run('delete_list',{}, {...state,sharedTaskLists:[]}))
 assert.throws(()=>run('move_task',{target:'abc',destination:'Hidden'}))
 const removed=run('delete_list').body
 assert.deepEqual(removed.sharedTaskLists,['Office'])
 assert.deepEqual(removed.tasks,[{...item,listName:''}])
 assert.equal(item.listName,'Home')
})

import {minute,empty,types,activityStates,stateOf,running,validate,closeDay,resumeEntry,usableId,totals,fmt,buckets,nextDate,elapsed,stamp} from './time.js'
import {defaults} from './ledger.js'

// Both HTTP and the review screen validate independently. Only these fields can cross the boundary.
export const draftKinds=['activity','task','wake','sleep','hold','resume','finish']
export function cleanDraft(input){
  const {kind,date,name='',type,start='',end='',due='',notes='',target='',category=''}=input||{}
  if(!draftKinds.includes(kind))throw Error('Choose a draft kind.')
  if([name,start,end,due,notes,category,target].some(x=>typeof x!=='string')||notes.length>1500||name.length>160||category.length>80)
    throw Error('Check text fields and lengths.')
  if(kind==='task'){
    const {listName='',items,completeIds}=input
    if(typeof listName!=='string'||listName.length>80||listName.trim()!==listName)throw Error('Check the list name.')
    if(items!==undefined||completeIds!==undefined){
      const batch=items??completeIds
      if(!listName||name||notes||due||!Array.isArray(batch)||!batch.length||batch.length>20||(items!==undefined&&completeIds!==undefined))
        throw Error('Use a named list with either 1–20 new items or completion IDs.')
      if(completeIds){
        if(!completeIds.every(usableId)||new Set(completeIds).size!==completeIds.length)throw Error('Choose distinct task IDs.')
        return {kind,listName,completeIds}
      }
      return {kind,listName,items:items.map(t=>{
        const {name,due}=cleanDraft({kind:'task',name:t?.name,due:t?.due})
        return {name,due}
      })}
    }
    if(!name.trim())throw Error('Enter a task name.')
    if(due)minute(due+'T12:00')
    return {kind,name:name.trim(),due,notes,listName}
  }
  if(typeof date!=='string')throw Error('Specify the wake date.')
  minute(date+'T12:00')
  if(kind==='activity'){
    const state=input.state??(end?'Completed':'In Progress')
    if(!types.includes(type)||!activityStates.includes(state))throw Error('Check type and status.')
    const row={name:name.trim(),type,start,end,state,notes,category:category.trim()||(type==='Work'?'Operations':type)}
    validate({...empty(date),items:[{...row,id:'preview'}]})
    return {kind,date,...row}
  }
  if(!['wake','sleep'].includes(kind)&&!usableId(target))throw Error('Select one saved interval by ID.')
  const time=['wake','resume'].includes(kind)?start:end
  minute(time)
  if(kind==='wake'&&!time.startsWith(date+'T'))throw Error('Wake date mismatch.')
  return {kind,date,...(kind==='wake'?{start}:kind==='sleep'?{end}:{target,...(kind==='resume'?{start}:{end})})}
}
export function timeSummary(d,now){
  if(!d.wake)return 'Wake time missing. Totals unavailable.'
  const {awake,values}=totals(d,now)
  return [...buckets,'Awake'].map((s,i)=>s+' '+fmt([...values,awake][i])).join(' · ')+(d.sleep?'':' (partial)')
}
export function describeDraft(x){
  if(x.kind==='task'&&x.items)return x.listName+' · Add '+x.items.length+(x.items.length===1?' task':' tasks')
  if(x.kind==='task'&&x.completeIds)return x.listName+' · Mark '+x.completeIds.length+' done'
  if(x.kind==='task')return (x.listName?x.listName+' · ':'')+x.name+' · '+(x.due?'Due '+x.due:'No due date')
  if(x.kind==='activity')return x.name+' · '+x.type+' / '+x.category+' · '+x.state+' · '+(x.start||'Untimed')+(x.end?' to '+x.end:'')
  return x.kind+' · '+(x.start||x.end)
}
export function proposal(raw,id,dayData,settings,now){
  const x=cleanDraft(raw), {kind,date,...fields}=x
  const line=describeDraft(x)+(x.notes?'\n'+x.notes:'')
  const sameName=r=>r.name.trim().toLowerCase()===x.name?.toLowerCase()
  if(kind==='task'){
    const shared=settings.sharedTaskLists?.includes(x.listName)
    const privacy=shared?'Shared list · Hermes can read titles, due dates and completion status.':'Private list · hidden from Hermes lookups.'
    const list=settings.tasks.slice()
    if(x.completeIds){
      const selected=x.completeIds.map(key=>list.find(t=>t.id===key&&t.listName===x.listName))
      if(!shared||selected.some(t=>!t||t.done))throw Error('Refresh the shared list. One or more tasks are missing, private or already done.')
      const updated=list.map(t=>selected.includes(t)?{...t,done:true,completedOn:stamp(now).slice(0,10)}:t)
      return {target:'tasks',body:{...settings,tasks:updated},line:line+'\n'+selected.map(t=>'✓ '+t.name+(t.due?' · '+t.due:'')).join('\n')+'\nOther tasks and timers stay unchanged.'}
    }
    const adds=x.items||[{name:x.name,due:x.due}]
    for(const [i,t] of adds.entries()){
      if(list.some(r=>r.name.trim().toLowerCase()===t.name.toLowerCase()&&r.due===t.due&&(r.listName||'')===x.listName&&!r.done))
        throw Error('An open task already matches. Check Tasks first.')
      list.push({...t,listName:x.listName,id:x.items?id+'-'+i:id,notes:x.notes||'',done:false})
    }
    const detail=x.items?adds.map((t,i)=>(i+1)+'. '+t.name+' · '+(t.due||'No due date')).join('\n')+'\n':''
    return {target:'tasks',body:{...settings,tasks:list},line:line+'\n'+detail+privacy}
  }
  let d={...dayData,items:dayData.items.map(r=>({...r}))},extra=''
  if(date!==d.date)throw Error('Review the correct wake date.')
  if(kind==='activity'){
    if(d.items.some(r=>sameName(r)&&r.start===x.start&&r.type===x.type))throw Error('Similar entry already saved. Check the timeline.')
    const c=settings.lists.find(r=>r.kind==='category'&&r.label===x.category)
    if(!c&&!Object.hasOwn(defaults,x.category))throw Error('Unknown category. Add it in Settings or request a corrected draft.')
    d.items.push({...fields,id,...(c?{categoryId:c.id}:{})})
  }else if(kind==='wake'){
    if(d.wake)throw Error('Wake time already set. Correct it in Timeline.')
    d.wake=x.start
  }else if(kind==='sleep'){
    if(d.sleep||!d.wake)throw Error('Check the existing bedtime and wake time in Timeline.')
    const open=d.items.filter(running)
    extra=open.length?'\nFinish at bedtime:\n'+open.map(r=>r.name+' from '+r.start).join('\n'):'\nNo running timers.'
    d=closeDay(d,x.end)
  }else{
    const old=d.items.find(r=>r.id===x.target)
    if(!old)throw Error('The target interval is missing.')
    extra='\n'+old.name+' · '+old.type+' · '+old.start+' – '+(old.end||'open')
    if(kind==='resume')d.items.push(resumeEntry(old,x.start,id))
    else{
      if(!running(old))throw Error('The selected timer is no longer running.')
      old.state=kind==='hold'?'On Hold':'Completed'
      old.end=x.end
    }
  }
  validate(d)
  return {target:date,body:d,line:line+extra+'\n\nWake date '+date+' · '+d.status+'\n'+timeSummary(d,now)}
}
export function morningText({id,tasks,yesterday}){
  const date=id.slice(8)
  const due=tasks.map(t=>(t.due<date?'Overdue · '+t.due:'Today')+' — '+t.name)
  return ['Good morning · '+date,due.join('\n')||'No tasks scheduled today.',due.length?'Start with '+tasks[0].name+'.':'',
    'Yesterday · '+(yesterday?timeSummary(yesterday):'No day saved.'),'Saved tasks only. Calendar and mail were not checked.'].filter(Boolean).join('\n\n')
}
const reportDate=date=>new Date(date+'T12:00Z').toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'})
export function bedtimeText(d,tasks,prev,sharedLists=[]){
  if(!d.wake||!d.sleep)throw Error('Set wake time and close this day first.')
  const {runs,awake,values}=totals(d)
  const clock=time=>{
    const date=time.slice(0,10), hour=Number(time.slice(11,13))
    return (hour%12||12)+time.slice(13,16)+(hour<12?' AM':' PM')+(date===d.date?'':' on '+reportDate(date))
  }
  const span=(a,b)=>clock(a)+' – '+clock(b)
  const gaps=runs.filter(r=>r.k===4).map(r=>span(stamp(r.a),stamp(r.b))+' · '+fmt(r.b-r.a))
  const events=d.items.slice().sort((a,b)=>(a.start||'').localeCompare(b.start||'')).map(r=>{
    const when=!r.start?'Untimed':r.end?span(r.start,r.end)+' · '+fmt(elapsed(r,d,minute(d.sleep)))+' elapsed':clock(r.start)+' · no end'
    return when+'\n'+r.name+' · '+r.type+' · '+stateOf(r)
  })
  const tomorrow=nextDate(d.date)
  const due=tasks.filter(t=>!t.done&&t.due&&t.due<=tomorrow).sort((a,b)=>a.due.localeCompare(b.due))
    .map(t=>reportDate(t.due)+' · '+t.name)
  const undated=tasks.filter(t=>!t.done&&!t.due&&sharedLists.includes(t.listName)).map(t=>t.listName+' · '+t.name)
  const finished=tasks.filter(t=>t.done&&t.completedOn===d.date).map(t=>t.name)
  const section=(label,rows,empty)=>label+'\n'+(rows.length?rows.map(s=>'• '+s).join('\n'):empty)
  return ['Daily summary · '+reportDate(d.date)+'\n'+d.status+' · Eastern time',
    'Wake '+clock(d.wake)+'\nBedtime '+clock(d.sleep)+'\nAwake '+fmt(awake),
    prev?.sleep&&prev.sleep<d.wake?'Previous sleep '+fmt(minute(d.wake)-minute(prev.sleep)):'',
    'Time breakdown\n'+buckets.map((b,i)=>(i===0?'Productive after breaks':b)+' · '+fmt(values[i])).join('\n'),
    'Timeline\n'+(events.join('\n\n')||'No entries.'),
    section('Buffer time',gaps,'None.'),
    section('Completed today',finished,'None recorded.'),
    section('Due through '+reportDate(tomorrow),due,'No tasks due through this date.'),
    undated.length?section('Open without a due date',undated):''].filter(Boolean).join('\n\n')
}

// Place is independent of the date on the timeline. Match a whole city prefix,
// including lists like New York Home and Philadelphia Warehouse.
export function taskPlace(label=''){
  const key=label.trim().toLowerCase().replace(/[.,]/g,'')
  if(/^(new york( city)?|nyc|ny)(?:$|[ –—:/-])/.test(key))return 'New York'
  if(/^(philadelphia|philly|phila)(?:$|[ –—:/-])/.test(key))return 'Philadelphia'
  if(!key||key==='general'||key==='general tasks')return 'General'
  return 'Other'
}
export function citySelection(rows,city,scope,day){
  const here=scope==='here'
  const localCity=here||scope==='local'?city:scope
  const tasks=[],deadlines=[]
  for(const task of rows){
    if(task.done)continue
    const place=taskPlace(task.listName)
    if(scope==='all'||place===localCity||(here&&place==='General'))tasks.push(task)
    else if(here&&place!=='Other'&&task.due&&task.due<=nextDate(day))deadlines.push(task)
  }
  const byDue=(a,b)=>(a.due||'9999-12-31').localeCompare(b.due||'9999-12-31')
  return {tasks:tasks.sort(byDue),deadlines:deadlines.sort(byDue)}
}

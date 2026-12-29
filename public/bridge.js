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
    if(!name.trim())throw Error('Enter a task name.')
    if(due)minute(due+'T12:00')
    return {kind,name:name.trim(),due,notes}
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
  if(x.kind==='task')return x.name+' · '+(x.due?'Due '+x.due:'No due date')
  if(x.kind==='activity')return x.name+' · '+x.type+' / '+x.category+' · '+x.state+' · '+(x.start||'Untimed')+(x.end?' to '+x.end:'')
  return x.kind+' · '+(x.start||x.end)
}
export function proposal(raw,id,dayData,settings,now){
  const x=cleanDraft(raw), {kind,date,...fields}=x
  const line=describeDraft(x)+(x.notes?'\n'+x.notes:'')
  const sameName=r=>r.name.trim().toLowerCase()===x.name?.toLowerCase()
  if(kind==='task'){
    if(settings.tasks.some(t=>sameName(t)&&t.due===x.due&&!t.done))throw Error('An open task already matches. Check Tasks first.')
    return {target:'tasks',body:{...settings,tasks:[...settings.tasks,{...fields,id,done:false}]},line}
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
export function bedtimeText(d,tasks,prev){
  if(!d.wake||!d.sleep)throw Error('Set wake time and close this day first.')
  const {runs}=totals(d)
  const gaps=runs.filter(r=>r.k===4).map(r=>stamp(r.a)+' – '+stamp(r.b))
  const events=d.items.slice().sort((a,b)=>(a.start||'').localeCompare(b.start||'')).map(r=>
    (r.start?r.start+' – '+(r.end||'no end')+' · '+fmt(elapsed(r,d,minute(d.sleep))):'Untimed')+' · '+r.name+' · '+r.type+' · '+stateOf(r))
  const tomorrow=nextDate(d.date)
  const open=tasks.filter(t=>!t.done&&t.due&&t.due<=tomorrow).map(t=>t.due+' · '+t.name)
  const finished=tasks.filter(t=>t.done&&t.completedOn===d.date).map(t=>t.name)
  return ['Wake '+d.wake+' · Sleep '+d.sleep+' · '+d.status,
    prev?.sleep&&prev.sleep<d.wake?'Previous sleep '+fmt(minute(d.wake)-minute(prev.sleep)):'',
    timeSummary(d),'Timeline\n'+(events.join('\n')||'No entries.'),'Gaps\n'+(gaps.join('\n')||'None.'),
    'Tasks marked done this day\n'+(finished.join('\n')||'None with a recorded completion date.'),
    'Open through '+tomorrow+'\n'+(open.join('\n')||'No tasks scheduled.')].filter(Boolean).join('\n\n')
}

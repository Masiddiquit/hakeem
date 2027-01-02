import {taskChoices,describeTask,priorityOrder,checkTask} from './task-details.js'
import {namedLists,newList,changeList,withTasks,citySelection,cleanDraft,proposal,describeDraft,bedtimeText} from './bridge.js'
import {overnight,away} from './time.js';
import {shiftMonth,datesIn,windows,statusRange,weekday,summarize,combine,countTitles,hourTitles,checkLists,defaults,resolveDay} from './ledger.js';
import {icons} from './icons.js';
import { local, nextDate, stamp, minute, fmt, empty, validate, closeDay, totals, search, csv, buckets, types, statuses, stateOf, running, elapsed, activityStates, resumeEntry, isLive } from './time.js';
const $ = s => document.querySelector(s), app = $('#app'), modal = $('#modal');
const preview = false;
const today = () => preview?'2026-12-21':local().slice(0,10);
let displayName=preview?'Demo':'Owner';
const initials=()=>displayName.split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase();
let date = today(), view = 'Today', signedIn = false, invitation = '', records = new Map(), filter = {}, busy = false;
let theme='System';try{theme=localStorage.getItem('hk-theme')||'System'}catch{}
const sys = matchMedia('(prefers-color-scheme: dark)');
function appearance() { document.documentElement.dataset.theme = (theme === 'System' ? (sys.matches ? 'Dark' : 'Light') : theme).toLowerCase(); }
sys.onchange = appearance;
appearance();
const esc = x => String(x ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const pretty = d => new Date(d + 'T12:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const clock = s => s ? ((+s.slice(11, 13) % 12) || 12) + s.slice(13, 16) + (+s.slice(11, 13) < 12 ? ' AM' : ' PM') : 'Open';
const period = r => !r.start ? 'No time logged' : clock(r.start) + ' – ' + (r.end?clock(r.end):stateOf(r)==='Pending'?'Pending':'Open') + (r.end && r.start.slice(0, 10) !== r.end.slice(0, 10) ? ' ('+r.end.slice(0,10)+')' : '');
const colors = ['#6aa89e','#c4a06c','#9a6b84','#7d8a3e','#7a776f','repeating-linear-gradient(45deg,#a8a49c 0 3px,#deddd9 3px 6px)'];
const btn = (action, name, cls = '') => '<button type="button" class="' + cls + '" data-act="' + esc(action) + '">' + name + '</button>';
const field = (name, label, value = '', type = 'text', extra = '') => '<label>' + label + '<input name="' + name + '" type="' + type + '" value="' + esc(value) + '" ' + extra + '></label>';
const select = (name, label, values, v) => '<label>' + label + '<select name="' + name + '">' + values.map(a => '<option value="' + esc(a) + '" ' + (v === a ? 'selected' : '') + '>' + esc(a || (name==='state'?'All statuses':'All types')) + '</option>').join('') + '</select></label>';
const card = s => '<section class="card">' + s + '</section>';
const top = (a, b = '') => '<div class="flex"><h2>' + a + '</h2>' + b + '</div>';
const days = () => [...records.values()].filter(r => r.id !== 'tasks').map(r => getDay(r.id)).sort((a, b) => b.date.localeCompare(a.date));
const day = () => getDay(date);
const tasks = () => records.get('tasks')?.body?.tasks || records.get('tasks')?.body || [];
const val = form => Object.fromEntries(new FormData(form));
const newId = () => crypto.randomUUID();
let timer;
function say(msg) { clearTimeout(timer); $('#toast').textContent = msg; timer = setTimeout(() => $('#toast').textContent = '', 5500); }
function openModal(name, s) {
    modal.className=''
    modal.innerHTML = top(name, btn('cancel', 'Close', 'link')) + s + '<p role="alert" class="bad" id="error"></p>';
    if (!modal.open) modal.showModal();
    modal.scrollTop=0;
}
// Keep the underlying editor or review open. Signing in never replays a write.
const reauth=document.createElement('dialog')
reauth.id='reauth'
document.body.append(reauth)
const rememberDevice='<label class="remember"><input type="checkbox" name="remember" checked>Keep me signed in on this device</label>'
function signInAgain(){
 reauth.innerHTML='<h2>Session expired</h2><p>Sign in again, then retry. Your open draft stays here.</p><form id="renew" class="stack">'+field('email','Email','','email','autocomplete="username" required')+field('password','Password','','password','autocomplete="current-password" required')+rememberDevice+submit('Sign in again')+btn('dismissRenew','Back','link')+'</form><p role="alert" class="bad"></p>'
 reauth.showModal()
}
reauth.addEventListener('close',()=>{reauth.innerHTML=''})
const problem = e => {
 if(reauth.open){reauth.querySelector('[role=alert]').textContent=e.message;return}
 if(e.expired){signInAgain();return}
 if(!modal.open)return say(e.message)
 $('#error').textContent=e.message
 $('#error').scrollIntoView?.({block:'nearest'})
}
const agentBrowser=!preview&&new URLSearchParams(location.search).get('hermes')==='1'
async function api(method, body, suffix = '') {
    const headers = { 'Content-Type':'application/json', 'X-Hakeem-Client':agentBrowser?'hermes-browser':'web' }
    if(body?.activate && invitation)headers.Authorization='Bearer '+invitation
    const request=()=>fetch('/api/records'+suffix,{method,cache:'no-store',credentials:'same-origin',headers,body:body&&JSON.stringify(body)})
    // One tab at a time can rotate the browser's shared refresh cookie.
    const r = navigator.locks ? await navigator.locks.request('hakeem-session', request) : await request()
    const data = await r.json();
    if (!r.ok){
        const error=Error(data.error || 'Unable to verify records.')
        error.status=r.status
        error.expired=r.status===401 && signedIn && !body?.login && !body?.activate && !body?.logout
        throw error
    }
    return data;
}
async function load() {
    if (preview)
        return;
    const all = [];
    for (;;) {
        const batch = await api('GET', null, '?offset=' + all.length);
        all.push(...batch);
        if (batch.length < 50)
            break;
    }
    records = new Map(all.map(r => [r.id, r]));
    await refreshPlace()
    displayName=settingsBody().profile||displayName
    if(date===today())date=currentDay()
}
function login(){
 const params=new URLSearchParams(location.hash.slice(1))
 const activate=!preview&&['invite','recovery'].includes(params.get('type'))&&params.get('access_token')
 if(!preview&&location.hash)history.replaceState(null,'',location.pathname)
 signedIn=false
 invitation=activate||''
 const form=activate?'<h1>Set your password</h1><p>Choose a unique password for your private Hakeem account.</p><form id="activate" class="stack">'+field('password','New password','','password','minlength="12" autocomplete="new-password" required')+field('confirm','Repeat password','','password','minlength="12" autocomplete="new-password" required')+'<button class="main">Save password</button></form>':'<h1>Welcome back</h1><p>Sign in to your private workspace.</p><form id="login" class="stack">'+field('email','Email','','email','autocomplete="username" required')+field('password','Password','','password','autocomplete="current-password" required')+rememberDevice+'<button class="main">Sign in</button></form>'
 app.innerHTML='<div class="login"><div class="cover"><h1>Make every<br>hour yours.</h1><p>Keep a private timeline of work, travel and everything in between.</p></div><section>'+brand+form+'<small>Owner access only · No public registration</small></section></div>'
 if(params.get('error'))say('This invitation cannot be used. Request a new link.')
}
async function save(id, body, quiet=false) {
    if(id==='tasks' && Array.isArray(body))body=withTasks(settingsBody(),body)
    const revision = records.get(id)?.revision || 0;
    const row = preview ? { id, body, revision: revision + 1 } : await api('POST', { id, body, revision });
    records.set(id, {id:row.id,body:row.body,revision:row.revision});
    if(id==='tasks' && body.profile)displayName=body.profile
    if(quiet)return
    modal.close();
    render();
    say(preview ? 'Preview updated for this session.' : 'Saved.');
}
function row(r, withDay = false) {
    const dur = lengthLabel(r,getDay(r.date||date));
    const co = colors[[0, 1, 1, 2, 3][types.indexOf(r.type)]];
    return '<div class="row"><span class="dot" style="--co:' + co + '">' + icon(r.type) + '</span><div><strong>' + esc(r.name) + '</strong><small>' + (withDay ? pretty(r.start?.slice(0, 10) || r.date) + ' · ' : '') + period(r) + ' · ' + esc(typeName(r)) + ' · ' + esc(stateName(r)) + '</small>' + (r.notes ? '<p class="notes">' + esc(r.notes) + '</p>' : '') + '</div><b>' + dur + '</b>' + btn('edit|' + (r.date || date) + '|' + r.id, 'Edit', 'link') + '</div>';
}
function resultRows() {
    const rows = search(days(), filter,nowMin());
    const details = [filter.q, filter.type, filter.state, filter.from && 'From ' + filter.from, filter.to && 'Through ' + filter.to, filter.at, filter.until].filter(Boolean).map(esc).join(' · ');
    return card(top(rows.length + ' matching activities') + '<p>' + details + '</p>' + rows.map(x => row(x, true)).join('') + (rows.length ? '' : '<p>Try a wider date range or clear filters.</p>'));
}
function advanced() {
    const f = filter;
    const form = '<form id="find"><div class="grid filters">' + field('q', 'Activity or description', f.q, 'search') + select('type', 'Activity type', ['', ...types], f.type) + select('state','Activity status',['',...activityStates],f.state) + field('from', 'From date', f.from, 'date') + field('to', 'Through date', f.to, 'date') + field('at', 'At time or from', f.at, 'time') + field('until', 'Through time', f.until, 'time') + '</div><p>Use one time to see what was happening at that minute. Dates follow the calendar in Eastern time.</p><div class="actions"><button class="main">Search history</button>' + btn('range|30', 'Last 30 days') + btn('range|365', 'Last year') + btn('range|0', 'Clear') + '</div></form>';
    return card(top('Find an activity') + form) + reportButtons(true) + resultRows();
}
function reportButtons(filtered) {
    return '<div class="actions no-print" style="margin-bottom:18px">' + btn(filtered ? 'matches' : 'csv', 'Download CSV', 'main') + btn('html', 'Download HTML') + btn('print', 'Print / save PDF') + (filtered ? '' : btn('backup', 'Download JSON backup')) + '</div>';
}
function download(filename, data, type) {
    const a = document.createElement('a');
    const url = URL.createObjectURL(new Blob([data], { type }));
    a.href = url;
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function exportCSV(matches) {
    const d = day();
    const found = matches ? search(days(), filter,nowMin()) : d.items.map(r => ({ ...r, date, status: d.status }));
    const rows = [['Wake date', 'Day status', 'Activity', 'Type', 'Category', 'Status', 'Start (Eastern)', 'End (Eastern)', 'Elapsed minutes', 'Notes'],
        ...found.map(r => [r.date, r.status, r.name, typeName(r), r.category, stateName(r), r.start, r.end, r.start ? duration(r,getDay(r.date)) : '', r.notes])];
    if (!matches) {
        const {awake,values}=dayStats(d)
        rows.push([], ['Wake', 'Sleep', 'Awake minutes', ...buckets.map(s => s + ' minutes')], [d.wake, d.sleep, awake, ...values],
            ['Travel and delivery include overlapping activities. Personal time takes priority over work.'])
    }
    download('Hakeem-' + (matches ? 'history' : date) + '.csv', csv(rows), 'text/csv;charset=utf-8');
}
function connections() {
    return card(top('Connection status') + '<p>Open Assistant to manage private drafts and outgoing reports.</p>' + [
        ['Personal Gmail', 'Reading your inbox needs separate permission from sending reports.'],
        ['University email', 'Your school may require approval from its IT administrator.'],
        ['Calendar', 'Planned events and actual activity records stay separate.']
    ].map(([name, info]) => '<div class="row"><div><b>' + name + '</b><p>' + info + '</p></div><small>Not connected</small></div>').join(''));
}
// View templates. The preview and owner workspace use the same rendering paths.
const nav = [['Today','sun'],['Timeline','align-start-vertical'],['History','calendar-days'],['Dashboard','layers'],['Tasks','list-checks'],['Reports','files'],['Assistant','sparkles'],['Inbox','mail'],['Memory','brain'],['Import data','download'],['Settings','settings-2']]
const ic=(name,size=20)=>`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[name]||icons.circle}</svg>`
const icon=k=>ic(({Work:'briefcase-business',Personal:'heart',Travel:'car',Break:'coffee',Delivery:'package'})[k]||k)
const ib=(a,ico,title)=>`<button class="flat" data-act="${esc(a)}" title="${esc(title)}" aria-label="${esc(title)}">${ic(ico,22)}</button>`
const big=(action,text,ico='plus',cls='main')=>btn(action,ic(ico,18)+'<span>'+text+'</span>',cls+' cta')
const brand='<div class="brand"><i></i>Hakeem</div>'
const dark=()=>document.documentElement.dataset.theme==='dark'
const dateLabel=(s,year=true)=>new Date(s+'T12:00Z').toLocaleDateString('en-US',{timeZone:'UTC',weekday:'long',month:'long',day:'numeric',...(year?{year:'numeric'}:{})})
const who=()=>esc(displayName||'Owner')
const isDemoDate=()=>preview&&date==='2026-12-21'
const nowMin=()=>preview?minute('2026-12-21T22:30'):Math.floor(Date.now()/60000)
const dayStats=d=>totals(d,nowMin())
const kindIndex=r=>[0,1,1,2,3][types.indexOf(r.type)]??4
const catIcon=r=>{
 const s=r.name.toLowerCase()
 for(const [word,name] of [['read','book-open'],['study','graduation-cap'],['dinner','utensils'],['workout','dumbbell'],['morning','sunrise'],['email','mail'],['call','phone']])if(s.includes(word))return name
 return ({Work:'briefcase-business',Personal:'heart',Break:'coffee',Travel:'car',Delivery:'package'})[r.type]||'clock'
}
const mark=(im,i=-1)=>`<span class="mark" style="--co:${colors[i]||'var(--accent)'}">${ic(im)}</span>`
const dot=i=>`<i class="key" style="background:${colors[i]}"></i>`
const note=s=>'<div class="notice">'+ic('info')+'<span>'+s+'</span></div>'
const actionRow=(name,sub,detail,im,i,act='')=>`<${act?'button type="button" data-act="'+esc(act)+'"':'div'} class="listrow">${mark(im,i)}<span class="grow"><strong>${esc(name)}</strong><small>${esc(sub)}</small></span><b>${esc(detail)}</b></${act?'button':'div'}>`
const group=(title,rows,cls='')=>`<section class="card list ${cls}"><h2>${title}</h2>${rows.map(row=>actionRow(...row)).join('')}</section>`
const divider=(a,b)=>'<div class="pair">'+a+b+'</div>'
const sorted=d=>d.items.slice().sort((a,b)=>(a.start||'').localeCompare(b.start||''))
const duration=(r,d)=>elapsed(r,d,nowMin())
const lengthLabel=(r,d)=>!r.start?'—':running(r)&&!isLive(d,nowMin())?'Open':fmt(duration(r,d))
function itemRow(r,d){
 return actionRow(r.name,period(r)+' · '+stateName(r)+(r.category?' · '+r.category:''),lengthLabel(r,d),catIcon(r),kindIndex(r),'edit|'+d.date+'|'+r.id)
}
function axes(d,awake){
 if(!d.wake||!awake)return ''
 return '<div class="axis">'+[0,1,2,3,4].map(i=>'<span>'+clock(stamp(minute(d.wake)+Math.round(awake*i/4)))+'</span>').join('')+'</div>'
}
const overlapHelp='Travel and delivery keep their full time. Personal time and breaks take priority over work.'
function overview(d){
 const {runs,values,awake}=dayStats(d)
 const legend=buckets.map((k,i)=>'<div class="legend"><span>'+dot(i)+k+'</span><b>'+fmt(values[i])+'</b></div>').join('')
 const bar='<div class="strip">'+runs.map(({a,b,k})=>`<span title="${buckets[k]||'Work excluded'} · ${clock(stamp(a))} – ${clock(stamp(b))}" style="flex:${b-a};background:${colors[k]}"></span>`).join('')+'</div>'
 return {awake,bar,legend,values}
}
function totalCards(d){
 const {awake,values}=dayStats(d)
 return '<div class="totals">'+[...values,awake].map((v,i)=>'<div><small>'+(i===5?'Awake':dot(i)+buckets[i])+'</small><b>'+fmt(v)+'</b></div>').join('')+'</div>'
}
function dashboard(d){
 const {awake,bar,legend}=overview(d)
 const cutoff=d.wake?stamp(minute(d.wake)+awake):''
 const title=d.wake?clock(d.wake)+' – '+clock(cutoff)+(cutoff.slice(0,10)!==date?' · '+cutoff.slice(0,10):'')+(d.sleep?'':' · Partial'):'Set your wake-up time'
 const end=big('bounds',!d.wake?'Start day':d.sleep?'Edit day':'End day',!d.wake?'sun':'moon')
 const total=fmt(awake)+(awake&&!(awake%60)?' 00m':'')
 const quick=activeControls(d)
 const recent=sorted(d).reverse().slice(0,4).map(r=>itemRow(r,d)).join('')
 return `<section class="hero"><div><div class="cap">TIME AWAKE</div><b>${total}</b><span>${title}</span></div>${end}</section>
 ${cityStrip()}
 <section class="card glance">${top('Day at a glance',btn('nav|Timeline','View timeline','link'))}${bar}${axes(d,awake)}</section>
 ${quick?'<section class="card liveList"><h2>Open & pending</h2>'+quick+'</section>':''}
 <div class="split"><section class="card recent">${top('Recent activities',btn('nav|Timeline','See all','link'))}${recent||(d.wake?emptyView('No activities yet','Log your first activity.', 'add'):emptyView('Start a new day','Choose your waking time to begin.', 'bounds'))}</section>
 <section class="card timebalance"><h2>Activity totals</h2><div class="mobile">${bar}</div><div>${legend}</div><small>${helper(d)}</small></section>
 <div class="mobile shortcuts">${end}${btn('nav|Timeline','View full timeline','link')}</div></div>`
}
const emptyView=(title,msg,act)=>`<div class="empty">${mark('sunrise')}<h3>${esc(title)}</h3><p>${esc(msg)}</p>${act?btn(act,'Get started','link'):''}</div>`
function activeControls(d){
 const attention=d.items.filter(r=>!d.sleep&&(running(r)||(['Pending','On Hold'].includes(stateOf(r))&&!d.items.some(x=>x.resumedFrom===r.id))))
 return attention.map(r=>{
   const act=running(r)?'Hold':stateOf(r)==='On Hold'?'Resume':'Start'
   return '<div class="liveRow"><div><strong>'+esc(r.name)+'</strong><small>'+esc(stateName(r))+' · '+period(r)+'</small></div>'+btn('quickState|'+act+'|'+r.id,act)+(running(r)?btn('quickState|Finish|'+r.id,'Finish'):'')+'</div>'
 }).join('')
}
function timeline(d){
 if(!d.wake)return card(totalCards(d)+emptyView('Wake time missing',helper(d),'bounds')+activeControls(d)+sorted(d).map(r=>itemRow(r,d)).join(''))
 const {awake,runs}=dayStats(d),begin=minute(d.wake),scale=Math.max(awake,1)
 const rows=sorted(d).map(r=>({...r,k:kindIndex(r),a:r.start?minute(r.start):begin,minutes:duration(r,d)}))
 for(const {a,b,k} of runs.filter(r=>r.k===4))rows.push({name:'Unlogged time',start:stamp(a),end:stamp(b),k,a,minutes:b-a})
 const axis='<div class="ticks">'+'<i></i>'.repeat(5)+'</div>'
 const table=rows.sort((a,b)=>a.a-b.a).map(r=>{
   const desc=period(r)+' · '+(typeName(r)||'Buffer')+(r.category?' · '+r.category:'')+(r.notes?' · '+r.notes:'')
   const block=r.minutes?`<span class="block" style="--co:${colors[r.k]};left:${100*(r.a-begin)/scale}%;width:${100*r.minutes/scale}%"></span>`:''
   const activity=r.id?stateName(r):'Log activity'
   const flag=r.id && running(r) && !isLive(d,nowMin())?' · Check end':''
   return `<button type="button" class="track" data-act="${r.id?'edit|'+date+'|'+esc(r.id):'gap|'+r.a+'|'+r.minutes}" title="${esc(desc)}"><time>${r.start?clock(r.start):'—'}<small>${r.end?clock(r.end):''}</small></time><strong>${dot(r.k)}<span>${esc(r.name)}<small><em class="tag" style="--chip:${colors[r.k]}">${esc(r.category||typeName(r)||'Buffer')}</em> <em class="tag" style="--chip:${['#6e6b64','#7d8b96','#a8a49c','#8b7364','#c45c4a'][activityStates.indexOf(stateOf(r))]||colors[4]}">${esc(activity+flag)}</em>${r.notes?'<small class="trackNotes">'+esc(r.notes)+'</small>':''}</small></span></strong><span class="rail">${axis}${block}</span><b>${lengthLabel(r,d)}</b></button>`
 }).join('')
 const quick=activeControls(d)
 return `<section class="card dayTotals">${totalCards(d)}<small>${helper(d)}</small></section>
 ${quick?'<section class="card liveList"><h2>Open & pending</h2>'+quick+'</section>':''}
 <section class="card schedule"><div class="mapScroll"><div class="track titles"><span>TIME</span><span>ACTIVITY</span><div class="rail">${axes(d,awake)}</div><span>DURATION</span></div><div class="track titles dayMap"><span></span><span>AWAKE</span><div class="rail">${overview(d).bar}</div><span>${fmt(awake)}</span></div>${table||emptyView('No intervals yet','Log an activity to see its duration.','add')}</div></section>
 <div class="tools no-print">${btn('bounds','Wake, sleep & work status','link')}${btn('nav|Reports','View daily report','link')}</div>`
}
function week(){
 const dates=Array.from({length:7},(_,i)=>nextDate(date,i-6))
 const cols=dates.map(s=>{
  const d=getDay(s)
  const {awake}=dayStats(d)
  const bars=awake?`<i style="height:${Math.min(85,awake/17)}%;background:var(--teal)" title="Awake · ${fmt(awake)}"></i>`:''
  return `<button class="column" data-act="day|${s}"><span class="stackbar"><b>${awake?fmt(awake):'–'}</b>${bars}</span><small>${pretty(s).slice(0,3)+' '+Number(s.slice(8))}</small></button>`
 }).join('')
 return `<section class="card week">${top(dateLabel(dates[0],false).split(', ')[1]+' – '+(dates[0].slice(5,7)===date.slice(5,7)?Number(date.slice(8)):dateLabel(date,false).split(', ')[1]),btn('choose','Time awake','link'))}<div class="columns">${cols}</div></section>`
}
function historyView(){
 const recent=days().filter(d=>d.date<=date).slice(0,3).map(d=>[dateLabel(d.date,false),dateStatus(d)+(d.wake?'    /    '+clock(d.wake)+' – '+clock(d.sleep):''),fmt(dayStats(d).awake),d.status==='Day off'?'sun':'calendar',d.status==='Day off'?1:0,'day|'+d.date])
 const searchPanel=card('<h2>Find an activity</h2><form class="stack" id="quick">'+field('q','Search names and notes',filter.q||'','search')+select('type','Include',['',...types],filter.type)+submit(ic('search',18)+' Show matches')+btn('nav|Search','Search by date & time','link')+'</form>')
 return card(top('Monthly and annual totals',btn('nav|Dashboard','Dashboard →','link')))+week()+'<div class="split hist">'+group('Recent days',recent)+searchPanel+'</div>'
}
function report(){
 const d=day(),{bar,awake}=overview(d)
 const timed=s=>s?clock(s)+(s.slice(0,10)===date?'':' · '+s.slice(0,10)):'—'
 const lines=sorted(d).map(r=>`<div class="emailrow"><span>${timed(r.start)}<small>${r.end?timed(r.end):""}</small></span><strong>${dot(kindIndex(r))}${esc(r.name)}<small>${esc(stateName(r))} · ${esc(r.category||r.type)}${r.notes?'<br>'+esc(r.notes):''}</small></strong><span>${esc(typeName(r))}</span><b>${lengthLabel(r,d)}</b></div>`).join('')
 const tomorrow=tasks().filter(t=>!t.done&&t.due===nextDate(date)).map(t=>esc(t.name)).join(' · ')
 return `<div class="recap"><div class="no-print"><h1>Your evening<br>recap</h1><p>${preview?'Design sample. No email will be sent.':'Review your waking day and download a copy.'}</p>${reportButtons(false)}${!preview&&d.sleep?btn('previewMail','Review bedtime email','link'):''}${btn('choose','Change day','link')}</div><section class="card email"><div class="flex">${brand}<small>${dateLabel(date).toUpperCase()}</small></div><div class="emailhero"><h2>Your day in review</h2>${d.status} · ${d.wake?clock(d.wake)+' to '+(d.sleep?timed(d.sleep):'open (partial)')+'   •   '+fmt(awake)+' awake':'Awaiting wake time'}</div>${bar}${totalCards(d)}<small>${helper(d)}</small><h2>Your timeline</h2>${lines}<h3>Tomorrow</h3><p>${tomorrow||'No planned tasks'}</p>${btn('nav|Timeline','Open my day in Hakeem','link')}</section></div>`
}
let placeRecord=null, hereMode=true
const suggestedLists=['New York Home','Philadelphia','General']
async function refreshPlace(){
 if(preview)return
 try{
   const data=await bridgeCall('city')
   if(data.city!==placeRecord?.city){hereMode=true;taskFilter=''}
   placeRecord=data
 }catch(e){
   placeRecord=null
   if(e.expired)throw e
 }
}
function cityStrip(){
 if(preview)return ''
 const city=placeRecord?.city
 const status=city?'Last confirmed city':placeRecord?'Where are you?':'City unavailable'
 return '<section class="cityStrip no-print">'+ic('map-pin',20)+'<div><small>'+status+'</small><strong>'+esc(city||'Choose a city')+'</strong></div>'+
   btn('showCity',city?'Change city':placeRecord?'Set city':'Retry','link')+'</section>'
}
async function pickCity(){
 await refreshPlace()
 if(!placeRecord)throw Error('Unable to load your city. Try again.')
 render()
 const rows=placeRecord.history.map(r=>{
   const at=local(Date.parse(r.at))
   return '<li><b>'+esc(r.city)+'</b> · '+({initial:'Initial choice',website:'Website',hermes:'Hermes'}[r.source]||'Check-in')+
     '<small>'+pretty(at.slice(0,10))+' · '+clock(at)+' ET</small></li>'
 }).join('')
 openModal('Your city','<p>Hakeem remembers your last confirmed city until you change it. No GPS tracking. Your connected assistant can read this city and update it with Smart approval.</p>'+
   '<div class="cityOptions">'+['New York','Philadelphia'].map(c=>btn('setCity|'+c,ic(c===placeRecord.city?'circle-check':'map-pin',17)+c,c===placeRecord.city?'chosen':'')).join('')+'</div>'+
   '<h3>Recent check-ins</h3>'+(rows?'<ol class="cityHistory">'+rows+'</ol>':'<p>No check-ins yet.</p>'))
}
const taskLists=()=>namedLists({tasks:tasks(),taskListNames:records.get('tasks')?.body?.taskListNames,sharedTaskLists:sharedNames()})
let taskFilter=''
function taskSelect(t,key,label,blank){
 const values=taskChoices[key].map(v=>'<option value="'+esc(v)+'" '+(v===(t?.[key]||'')?'selected':'')+'>'+esc(v?v[0].toUpperCase()+v.slice(1):blank)+'</option>')
 return '<label>'+label+'<select name="'+key+'">'+values.join('')+'</select></label>'
}
function tasksPage(){
 const names=taskLists()
 if(!names.includes(taskFilter))taskFilter=''
 const here=!!placeRecord?.city&&hereMode
 const relevant=here?citySelection(tasks(),placeRecord.city,'here',today()):null
 const subset=here?relevant.tasks:tasks().filter(t=>!taskFilter||t.listName===taskFilter)
 const count=subset.filter(t=>!t.done).length
 const full=!!integration?.websiteAccess, shared=full||sharedNames().includes(taskFilter)
 const title=here?esc(placeRecord.city)+' + General':taskFilter?esc(taskFilter):'All tasks'
 const choices=card(top('Task lists',btn('newList','+ New list','link'))+
   '<div class="taskLists">'+(placeRecord?.city?btn('filterTasks|here','Here + General',here?'main':''):'')+
   ['',...names].map((n,i)=>btn('filterTasks|'+i,n?esc(n):'All tasks',!here&&taskFilter===n?'main':'')).join('')+'</div>'+
   (taskFilter?'<div class="flex"><p>'+count+' left · '+(subset.length-count)+' done · '+(shared?'Shared with Hermes':'Excluded from limited sharing')+'</p>'+btn('manageList','Manage list','link')+'</div>'+
     '<div class="taskLists">'+btn('newTask','+ Add task','link')+(full?'':btn('taskAccess',shared?'Stop sharing':'Share with Hermes','link'))+'</div>':
     '<small>'+(here?'Open tasks for '+esc(placeRecord.city)+' and General, including unfiled tasks. ':'')+(full?'Hermes has access to all lists, unfiled tasks and notes.':'New lists are shared with Hermes by default. Manage access in Assistant.')+'</small>'))
 const list=subset.slice().sort((a,b)=>Number(a.done)-Number(b.done)||priorityOrder(a,b)).map(r=>[r.name,(r.listName&&!taskFilter?r.listName+' · ':'')+(r.done?'Completed':r.due?pretty(r.due):'No due date')+(describeTask(r)?' · '+describeTask(r):''),r.done?'Done':r.due===nextDate(today())?'Tomorrow':'Open',r.done?'circle-check':/call/i.test(r.name)?'phone':/assign/i.test(r.name)?'graduation-cap':'package',r.done?-1:0,'taskDetail|'+r.id])
 const due=subset.filter(r=>!r.done&&r.due&&r.due<=today()).sort((a,b)=>a.due.localeCompare(b.due))
 const brief=card(top('Today & overdue',taskFilter?'':btn('newTask','+ Add task','link'))+(due.map(t=>actionRow(t.name,(t.due<today()?'Overdue · '+pretty(t.due):'Today')+(t.dueTime?' · '+t.dueTime+' ET':''),t.notes?'View notes':'Review','calendar',t.due<today()?3:0,'taskDetail|'+t.id)).join('')||'<p>No tasks scheduled today.</p>')+'<small>Saved tasks only · '+pretty(today())+' · Eastern time</small>')
 const alerts=relevant?.deadlines.length?group('Other city · due by tomorrow',relevant.deadlines.map(t=>[t.name,t.listName+' · '+pretty(t.due),'Review','calendar',3,'taskDetail|'+t.id])):''
 return cityStrip()+choices+alerts+brief+divider(list.length?group(title,list):card(emptyView(here?'No open tasks here':'No tasks yet',here?'Choose All tasks to see every list.':'Add a task with an optional due date.','newTask')),group('Personal tools',[
 ['Calendar','Meetings and classes','Details','calendar',1,'connections'],['Expenses','Find receipts in your notes','Search','wallet',2,'findNotes|receipt'],['Daily activities','Prayer, health and exercise','Open','heart',3,'nav|Timeline'],['Search activity notes','Find names and descriptions','Search','files',0,'findNotes|']]))+note('Adding a due date leaves the activity timeline unchanged. Open a task and select Start timer when you begin. Finish the timer and mark the commitment complete separately.')
}
function settings(){
 const pictures=['System','Light','Dark'].map(x=>`<button data-act="theme|${x}" class="skin ${theme===x?'chosen':''}"><i class="${x}"></i><span>${x}${ic(theme===x?'circle-check':'circle')}</span></button>`).join('')
 return listPanel()+card('<h2>Appearance</h2><div class="skins">'+pictures+'</div>')+divider(group('Connections',[
 ['Personal Gmail','7 AM briefing & bedtime recaps','Set up','mail',0,preview?'connections':'linkService|mail'],['University email','School authorization required','Details','graduation-cap',1,'connections'],['Hermes',preview?'Sample only':statusLabel('hermes'),connectionAction('hermes'),'monitor',2,preview?'connections':'linkService|hermes'],['Daily report','Review and download your recap.','Open','moon',0,'nav|Reports']]),group('Your data',[...(preview?[]:[['Refresh records','Check for changes from another device','Refresh','history',0,'reload']]),
 ['Private profile','Manage your name and preferences','Account','user',0,'profile'],['Memory & history','View tracking rules and history','View','brain',1,'nav|Memory'],['Data portability','Download a personal backup','Export','download',2,'backup'],[preview?'Reset preview':'Sign out',preview?'Clear the temporary workspace':'Close this session',preview?'Reset':'Sign out','log-out',3,preview?'reset':'logout']]))
}
let integration=null,reviewing=null
const bridgeCall=async(bridge,args={})=>{
 const r=await api('POST',{bridge,...args})
 if(agentBrowser&&r.ok&&(['smart','website_access'].includes(bridge)||(bridge==='revoke'&&args.service==='hermes'))){
   location.reload()
 }
 return r
}
const rev=id=>records.get(id)?.revision||0
const serviceName=k=>k==='mail'?'Personal email':'Hermes'
const connectionAction=k=>integration?.links[k]?'Manage':'Set up'
const statusLabel=k=>{
 const link=integration?.links[k]
 if(!integration)return 'Check connection'
 if(!link)return 'Not connected'
 return link.seen?'Last contact · '+local(Date.parse(link.seen)).replace('T',' ')+' ET':'Key created · awaiting first contact'
}
async function loadAssistant(){
 integration=null
 await load()
 integration=await bridgeCall('list')
}
function liveAssistant(){
 const list=integration?.drafts||[]
 const rows=list.map(({draft,id})=>{
   try{
     const x=cleanDraft(draft)
     const title=x.action?x.action.replace('_',' '):x.items?.length===1?x.items[0].name:x.items?'New checklist':x.completeIds?'Complete tasks':x.name||x.kind
     return [title,describeDraft(x),'Review','list-checks',0,'inspectDraft|'+id]
   }
   catch{return ['Unreadable draft','Request a corrected draft','Discard','list-checks',3,'discardDraft|'+id]}
 })
 const feed=card(top('Waiting for review',btn('syncAgent','Refresh','link'))+
   (rows.length?rows.map(row=>actionRow(...row)).join(''):'<p>'+(integration?'No pending drafts.':'Refresh to load drafts.')+'</p>')+
   '<small>Pending drafts stay out of your records until you approve them. Review every item in a checklist.</small>')
 const setup=group('Private connections',[
   ['Hermes',statusLabel('hermes'),connectionAction('hermes'),'monitor',0,'linkService|hermes'],
   ['Personal email',statusLabel('mail'),connectionAction('mail'),'mail',1,'linkService|mail'],
   ['Bedtime recap','View a closed day or review a summary manually.','Reports','moon',2,'nav|Reports']
 ])
 const history=[...integration?.mail||[],...integration?.requests||[]].sort((a,b)=>Date.parse(b.changed)-Date.parse(a.changed)).map(m=>'<p><b>'+esc(m.id.startsWith('report-')?'Requested report · '+m.id.slice(-6):m.id)+'</b><br>'+esc(({cancelled:'Cancelled',submitted:'Submitted to Google',queued:'Waiting for sender',claimed:'Delivery unverified · check Sent'})[m.state])+' · '+esc(local(Date.parse(m.changed)).replace('T',' '))+' ET</p>').join('')
 const readableSummary=s=>s.replace(/(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/g,(_,day,time)=>day+' '+clock('0000-00-00T'+time))
 const saves=(integration?.history||[]).map(r=>actionRow(readableSummary(r.summary),
   (r.undone_at?'Undone':'Saved')+' · '+local(Date.parse(r.saved_at)).replace('T',' ')+' ET',
   r.undoable?'Undo':'', 'history',0,r.undoable?'undoPreview|'+r.id:'')).join('')
 const smart=integration?.links.hermes||saves?card(top('Smart approval'+(integration.smart?' · On':' · Off'),integration.links.hermes?btn('linkService|hermes','Manage','link'):'')+
   '<p>'+(integration.smart?'Clear reports can save immediately. Check your latest automatic saves here.':'Hermes requests go to review. Enable automatic saves in Manage Hermes.')+'</p>'+
   (saves?saves+'<small>Undo is available for the latest automatic save until that record changes. It cannot recall an email.</small>':'')):''
 return divider(feed,setup)+smart+card(top('Report history')+(history||'<p>No messages queued yet.</p>')+'<small>Morning briefing at 7 AM Eastern after setup. With smart approval, a clear bedtime saved by Hermes queues one recap. Review other days in Reports.</small>')+
 note('Use a private Hermes chat. Try “I travelled from 8 AM to 4 PM and worked from 9 AM to noon.” Check both entries here. The trip keeps all eight hours.')
}
async function servicePanel(k){
 integration=await bridgeCall('list')
 const mail=k==='mail'
 const link=integration.links[k]
 openModal(serviceName(k),'<p>'+esc(statusLabel(k))+'</p>'+
   (mail?'<p>Send only to <b>'+esc(integration.email)+'</b>. The latest Google script checks for requested reports and daily recaps about once a minute. It requests your morning briefing at 7 AM Eastern, with retries until noon. Timing can vary.</p><p>The briefing includes due and overdue task titles and yesterday’s totals. No inbox or calendar access.</p><p>'+ (integration.reports?'Your sender supports requested reports.':'To add requested reports, use the latest Google script. If already installed, replace the code in your existing project. Keep the same key and trigger.')+'</p>'+btn('mailScript','Get Google script','link'):
     '<p>With limited access, Hermes can read your last confirmed city and update it with Smart approval. It can read the last seven waking dates, including activity names, types and times. New task lists are shared automatically, including empty lists. In Tasks, select Stop sharing to make a list private. Task notes stay private. It can submit drafts and check receipts. It cannot read notes or approve drafts.</p><p>Information used in chat may reach your chosen AI provider. Only connect a private agent.</p>'+
     (link?'<h3>Website data access · '+(integration.websiteAccess?'On':'Off')+'</h3><p>Includes all dates, notes, tasks, even unfiled items and lists excluded from limited sharing, reports, draft history, profile and labels. Your AI provider may receive these details. Smart approval allows direct edits and deletions. With Smart approval on, Hermes can also open the website in a 15-minute browser session, edit records and approve drafts on your instruction. This includes connection management and replacing keys. Switching off website access ends browser sessions.</p>'+btn('changeWebsite|'+(integration.websiteAccess?'off':'on'),integration.websiteAccess?'Return to limited sharing':'Allow all website data',integration.websiteAccess?'bad':'main')+'<h3>Smart approval · '+(integration.smart?'On':'Off')+'</h3><p>This key can '+(integration.smart?'':'be allowed to ')+'save activities, including late entries, start and finish timers, record wake and bedtime, add tasks and complete shared tasks. Bedtime closes running timers and queues one daily summary to your connected email. Unresolved drafts or conflicting times need review. This key can also queue requested reports with a compatible sender. Turning this off cancels unclaimed automatic recaps and requested reports. With website access on, Hermes can also make corrections and manage lists. Undo the last automatic save in Assistant.</p>'+btn('changeSmart|'+(integration.smart?'off':'on'),integration.smart?'Turn off smart approval':'Enable smart approval','main'):''))+
   '<p>'+(link?'Replacing this key stops the current connection.':'A private key will appear once. Never paste it into a chat.')+'</p><div class="actions">'+btn('makeKey|'+k,link?'Replace key':'Create private key','main')+(link?btn('stopKey|'+k,'Disconnect','bad'):'')+'</div>')
}
async function mailScript(){
 const r=await fetch('/mail-setup.txt',{cache:'no-store'})
 if(!r.ok)throw Error('Unable to load the Google script.')
 const source=(await r.text()).replace('__HAKEEM_SITE__',()=>JSON.stringify(location.origin)).replace('__HAKEEM_EMAIL__',()=>JSON.stringify(integration.email))
 openModal('Google Apps Script','<p>Open <a href="https://script.google.com/home" target="_blank" rel="noopener noreferrer">Google Apps Script</a> as '+esc(integration.email)+'. For an existing sender, replace all of Code.gs and save. This enables one-minute checks. Keep the same key and trigger. No deployment or reinstall is needed.</p><textarea id="pairValue" aria-label="Google script" readonly>'+esc(source)+'</textarea>'+btn('copySetup','Copy script','main')+'<p>For first setup only, paste the code into Code.gs and in Project Settings add the script property <b>HAKEEM_MAIL_KEY</b> using your private email key. Save and run <b>installHakeem</b> once. Review Google’s permissions. Check Triggers for <b>hakeemTick</b>.</p>'+btn('linkService|mail','Back to email setup','link'))
}
async function makeKey(k){
 const {secret,email}=await bridgeCall('pair',{service:k})
 const mail=k==='mail'
 const config='mcp_servers:\n  hakeem:\n    url: "'+location.origin+'/api/hermes"\n    headers:\n      Authorization: "Bearer '+secret+'"'
 openModal(serviceName(k)+' · private setup','<p>Shown once. Keep this private. Disconnect or replace it here if exposed.</p>'+
   (mail?'<p>Use this value for <b>HAKEEM_MAIL_KEY</b> in your private Google Apps Script project for '+esc(email)+'. Save it there before moving on.</p>':
    '<p>In Hermes add this remote HTTP server in your private MCP configuration. If config.yaml already has mcp_servers, merge only the hakeem block. Keep your other servers.</p>')+
   '<textarea aria-label="Private setup" readonly id="pairValue" autocomplete="off">'+esc(mail?secret:config)+'</textarea><div class="actions">'+btn('copySetup','Copy privately','main')+
   (mail?btn('mailScript','Get Google script'):btn('syncAgent','Check connection'))+'</div>'+
   (mail?'':'<p>Restart Hermes, open a new chat and ask it to run only the Hakeem connection_check tool. Refresh Assistant to verify contact.</p>'))
 integration.links[k]={seen:null}
 render()
}
modal.addEventListener('close',()=>{if(!modal.open&&$('#pairValue'))modal.innerHTML=''})
async function inspectDraft(id){
 await loadAssistant()
 render()
 const entry=integration.drafts.find(r=>r.id===id)
 if(!entry)throw Error('This draft is no longer pending.')
 const {draft}=entry
 try{
    if(draft.kind==='wake'&&days().some(d=>d.date<draft.date&&d.items.some(running)))throw Error('An older timer is still running. Finish it before approving a new wake time.')
    const plan=proposal(draft,id,getDay(draft.date||date),settingsBody(),nowMin(),rev('tasks'))
    reviewing={id,target:plan.target,body:plan.body,revision:rev(plan.target),settingsRevision:rev('tasks')}
    openModal('Review Hermes draft','<p class="draftText">'+esc(plan.line)+'</p><small>Eastern time · Only this proposal will be saved.</small><div class="actions">'+btn('approveDraft|'+id,'Approve & save','main')+btn('discardDraft|'+id,'Discard','bad')+'</div>')
 }catch(e){
    reviewing=null
    openModal('Check this draft','<p>'+esc(e.message)+'</p><p>'+esc(describeDraft(cleanDraft(draft)))+'</p>'+btn('discardDraft|'+id,'Discard','bad'))
 }
}
async function finishDraft(id,approve){
 if(approve&&reviewing?.id!==id)throw Error('Review the draft again.')
 const plan=reviewing
 await bridgeCall(approve?'approve':'discard',approve?plan:{id})
 reviewing=null
 modal.close()
 try{
    await loadAssistant()
    if(integration.drafts.some(x=>x.id===id)||approve&&rev(plan.target)<=plan.revision)throw Error()
    if(approve&&plan.target!=='tasks')date=plan.target
    render()
    say(approve?'Saved and verified.':'Draft discarded.')
 }catch{render();say('Refresh to verify the result before trying again.')}
}
async function previewMail(){
 const when=date
 await loadAssistant()
 date=when
 render()
 if(!integration.links.mail?.seen)return servicePanel('mail')
 if(integration.drafts.some(x=>x.draft.date===date||x.draft.kind==='task'))throw Error('Review pending drafts in Assistant before sending.')
 const message=bedtimeText(day(),tasks(),getDay(nextDate(date,-1)),sharedNames())
 const existing=integration.mail?.find(m=>m.id==='bedtime-'+date)
 if(existing)return openModal('Bedtime summary','<p>'+({submitted:'Submitted to Google. Check your inbox.',claimed:'The sender picked this up. Check Sent for delivery status.',queued:'Your summary is queued for pickup.'}[existing.state]||'Check report history.')+'</p><p>Current recap</p><p class="draftText">'+esc(message)+'</p>')
 reviewing={date,message,revision:rev(date),settingsRevision:rev('tasks')}
 openModal('Review bedtime email','<b>To '+esc(integration.email)+'</b><p>Hakeem | Daily summary | '+date+'</p><p class="draftText">'+esc(message)+'</p>'+btn('queueMail','Approve & queue email','main'))
}

function assistant(){
 if(!preview)return liveAssistant()
 return divider(group('Recent conversations',preview?[
 ['Record my morning','Telegram   /   3 draft activities','Review','mic',-1,'batch'],['When did I leave the warehouse?','Desktop   /   Matched one activity','4:15 PM','monitor',0,'nav|Timeline'],['Move my study session','WhatsApp   /   Pending review','Review','history',1,'edit|2026-12-21|demo-9'],['Summarize my day','iPhone   /   Review open activities','Open','moon',2,'bounds']]:[['No conversations yet','Hermes is not connected.','Details','mic',-1,'connections']]),group('Planned channels',[
 ['Hermes Mobile','Not connected','Details','smartphone',-1,'connections'],['Desktop & terminal','One local agent','Details','monitor',-1,'connections'],['Telegram','Personal chat only','Details','send',-1,'connections'],['WhatsApp','Dedicated number','Details','message-circle',-1,'connections']]))+note(preview?'Sample conversations show the review process. No messages are sent.':'Hermes integration is planned. Log activities directly in Timeline for now.')
}
function inbox(){
 return divider(group('Recent threads',preview?[
 ['Updated course schedule','University   /   4 messages','Action needed','graduation-cap',1],['Delivery window confirmed','Personal Gmail   /   3 messages','Tomorrow','truck',0],['Gym membership receipt','Personal Gmail   /   1 message','Receipt','receipt',2],['Library hours for winter break','University   /   2 messages','Read later','book-open',1]]:[['No accounts linked','Email sync is not active.','Details','mail',-1,'connections']]),
 group(preview?'Updated course schedule':'Mail accounts',preview?[
 ['What changed','Tuesday’s class moved to 6 PM.','','calendar',1],['Next action','Confirm that you can attend.','','list-checks',0],['Suggested reply','Thank you. I can attend at 6 PM.','','pencil',-1],['Review reply','Check recipient and full message.','Draft','send',-1]]:[['Personal Gmail','No permission granted','Details','mail',0,'connections'],['University email','No permission granted','Details','graduation-cap',1,'connections']]))+note('Messages stay in the original mailbox. Incoming email sync is off. Manage outgoing reports in Assistant.')
}
function memory(){
 return divider(group('Saved preferences',[
 ['English text replies','Preference   /   All channels','','languages',0],['Eastern time','Time zone   /   New York','','clock',2],['Review before saving','Rule   /   All activities','','list-checks',1],['Keep overlapping activities','Rule   /   Time tracking','','layers',-1]]),
 group('Tracker history',[
 ['Activity history','Search saved names and descriptions','Search','search',-1,'nav|Search'],...(preview?[['Supplier call','Dec 21    /    Telegram','Sample','phone',0],['Study session','Dec 20    /    iPhone','Sample','book-open',1]]:[]),['Download backup','Save your tracker data as JSON','Export','archive',-1,'backup']]))+note('These tracking rules are separate from Hermes memory. Chat history is not connected.')
}
function imports(){
 return divider(group('Check your records',preview?[
 ['Morning routine','Personal   /   Dec 20   /   7:00 – 8:30 AM','Ready','check',-1],['Visit family','Travel   /   Found an identical entry','Skip duplicate','copy',4],['Late shift break','Personal   /   Confirm the date after midnight','Review','moon',2],['Packing orders','Work   /   Missing an end time','Review','clock',2],['Other users’ records','Team rows are excluded.','Excluded','shield',4]]:[['No file selected','Hakeem JSON backup   /   One day at a time','Choose file','upload',0,'upload']]),
 card('<h2>Import summary</h2><p>Review a Hakeem backup and add a missing day. Existing days are never replaced.</p>'+big('upload','Choose JSON backup','upload')+'<input hidden type="file" accept=".json" id="file"><p>Hourline imports are still in planning. There is no connection to your company account.</p>'))+note('No missing time is guessed. Check the preview before you save anything.')
}
const views={Today:dashboard,Dashboard:ledger,Timeline:timeline,History:historyView,Tasks:tasksPage,Assistant:assistant,Inbox:inbox,Memory:memory,'Import data':imports,Settings:settings,Reports:report,Search:advanced}
function render(){
 const d=day(),dayname=dateLabel(date,false)
 const liveHeading=+local().slice(11,13)
 const greet=preview?'evening':liveHeading<12?'morning':liveHeading<18?'afternoon':'evening'
 const titles={
 Today:[date===today()?'Good '+greet+', '+who():'Day overview',dateLabel(date)+'    /    Eastern time'],
 Timeline:['Timeline',dayname+'    /    '+dateStatus(d)+'    /    Eastern time','Log activity'],
 Dashboard:['Dashboard','Explore your hours and activity history.','Open timeline','nav|Timeline','align-start-vertical'],
 History:['History','Browse your waking days, including overnight entries.','Import data','nav|Import data','download'],
 Search:['Search history','Find an activity by date, time or description.','View history','nav|History','history'],
 Reports:['Daily report',dateLabel(date),'View timeline','nav|Timeline','align-start-vertical'],
 Tasks:['Tasks & follow-ups','Plans stay separate from time you have already spent.','Add task','newTask'],
 Assistant:['Assistant','Private drafts and reports',preview?'Review drafts':integration?.links.hermes?'Manage Hermes':integration?'Connect Hermes':'Hermes settings',preview?'batch':'linkService|hermes','list-checks'],
 Inbox:['Inbox','Personal Gmail and university account','Account settings','nav|Settings','settings-2'],
 Memory:['Memory & history','Review tracking rules and find saved activities.','Search activities','nav|Search','search'],
 'Import data':['Bring your history','Import your own records    /    Review before saving','Choose file','upload','upload'],
 Settings:['Settings','Appearance, accounts and privacy','See mobile views','mobile','smartphone']
 }
 const [title,subtitle,call='Add activity',target='add',glyph='plus']=titles[view]
 const menu=nav.map(([name,im],i)=>{
  const label=({0:'MY DAY',6:'PERSONAL',9:'ACCOUNT'})[i]
  const counter=name==='Tasks'?'<b>'+(placeRecord?.city?citySelection(tasks(),placeRecord.city,'here',today()).tasks.length:tasks().filter(t=>!t.done).length)+'</b>':''
  return (label?'<div class="cap">'+label+'</div>':'')+btn('nav|'+name,ic(im,21)+name+counter,(view===name||view==='Search'&&name==='History')?'active':'')
 }).join('')
 const controls=ib('nav|Search','search','Search history')+ib('theme|'+(dark()?'Light':'Dark'),dark()?'sun':'moon','Change appearance')+ib('nav|Tasks','bell','Tasks')+big(target,call,glyph)
 const profile='<button data-act="profile" class="profile"><i>'+esc(initials())+'</i><span>'+who()+'<small>Personal space</small></span></button>'
 const displayDate=view==='Today'?dayname+'<span class="extraDate">, '+date.slice(0,4)+'    /    Eastern time</span>':subtitle
 const dateControl=['Today','Timeline','Reports'].includes(view)?btn('choose',displayDate,'subtitle'):'<span class="subtitle">'+subtitle+'</span>'
 const small=(document.body.classList.contains('phoneMode')?btn('mobile','← Exit phone preview','link'):btn('menu',brand,'flat'))+ib('theme|'+(dark()?'Light':'Dark'),dark()?'sun':'moon','Change theme')+ib('nav|Tasks','bell','Upcoming tasks')
 const mobileAction=['Dashboard','History','Search','Reports','Inbox','Memory','Assistant'].includes(view)?'<div class="mobile no-print">'+btn(target,call,'link')+'</div>':''
 const mobileNav=[['nav|Today','sun','Today'],['nav|History','calendar','History'],view==='Tasks'?['newTask','plus','Add task']:['add','plus','Add activity'],['nav|Assistant','sparkles','Assistant'],['menu','settings-2','All sections']].map(r=>ib(...r)).join('')
 app.innerHTML=`<aside>${brand}<nav>${menu}</nav><footer>${btn('mobile',ic('smartphone')+'iPhone views','flat')}${profile}</footer></aside>
 <main class="page-${view.split(' ')[0]}"><div class="mobile mast">${small}</div><header><div data-day-title="${date===today()?'Today':'Day overview'}"><h1>${title}</h1>${dateControl}</div><div class="toolbar">${controls}</div>${mobileAction}</header>
 ${['Today','Timeline'].includes(view)?dateTools(d):''}${views[view](d)}<div class="mobile bottom">${mobileNav}</div></main>
 ${preview?'<div class="proof"><b>HAKEEM　 /　 DESIGN REVIEW　 •　 SAMPLE DATA</b><span>Changes last until reload</span>'+btn('nav|Timeline','Timeline','link')+btn('nav|Reports','Reports','link')+'</div>':''}`
 if(view==='Dashboard')bindLedger()
}
const submit = s => '<button class="main">' + s + '</button>';
let pending = null;
function review(name, body, info, id = date) {
    pending = { id, body };
    openModal(name, '<p>' + esc(info) + '</p><div class="actions">' + btn('confirm', 'Approve & save', 'main') + btn('cancel', 'Cancel') + '</div>');
}
function workScreen(title,subtitle,content,side,asideTitle,asideText){
 openModal(title,'')
 modal.className='workScreen'
 modal.innerHTML=`<header><div><h1>${title}</h1><p class="subtitle">${subtitle}</p></div>${btn('cancel',ic('x',18)+' Close','flat')}</header>
 <div class="workGrid"><section class="card">${content}</section>
 <div><section class="card summary">${side}</section><section class="card help"><h3>${asideTitle}</h3><p>${asideText}</p></section></div></div><p role="alert" class="bad" id="error"></p>`
 modal.scrollTop=0
}
const metric=(name,value)=>'<div class="metric"><span>'+esc(name)+'</span><b>'+esc(value)+'</b></div>'
function activity(r, mode='', gap=null) {
 const d=day()

 const current=stamp(nowMin())
 const inDay=current>=(d.wake||date+'T00:00') && (!d.sleep || current<=d.sleep) && (current.slice(0,10)===date||isLive(d,nowMin()))
 const newStart=inDay && !d.sleep ? current : ''
 const continuing=mode==='Resume'||(mode==='Start'&&r.end)
 const start=gap?.start??(continuing?newStart:mode==='Start'?r.start||newStart:r?.start??newStart)
 const stop=mode==='Hold'||mode==='Finish'
 const end=gap?.end??(stop && inDay && current>start?current:continuing?'':r?.end||'')
 const state=gap?'Completed':stop?(mode==='Hold'?'On Hold':'Completed'):continuing||mode==='Start'?'In Progress':r?stateOf(r):d.sleep?'Completed':'In Progress'
 const choices=(key,options,current)=>[...options,...lists().filter(t=>t.kind===(key==='state'?'status':'type')).map(t=>t.id)].map(x=>'<label><input type="radio" name="'+key+'" value="'+esc(x)+'" '+(x===current?'checked':'')+'><span>'+esc(lists().find(t=>t.id===x)?.label||x)+'</span></label>').join('')
 const states=choices('state',activityStates,!mode&&custom('status',r?.statusId)?r.statusId:state)
 const categories=[...new Set([...Object.keys(defaults),...lists().filter(t=>t.kind==='category').map(t=>t.label),...days().flatMap(y=>y.items.map(x=>x.category).filter(Boolean))])]
 const timeField=(key,label,value)=>'<div>'+field(key,label,value,'datetime-local')+'<div class="timeActions"><button type="button" data-now="'+key+'" '+(inDay?'':'disabled')+'>Now</button><button type="button" data-clear="'+key+'">Clear</button></div></div>'
 const fields='<h2>Activity details</h2><form id="activity" class="stack">'+
 field('name','Name',r?.name,'text','required maxlength="160" placeholder="What are you doing?"')+
 field('category','Category',r?.category,'text','list="categories" maxlength="80" placeholder="Choose or type a category"')+
 '<div class="labelLinks">'+['category','type','status'].map(k=>btn('fromEditor|'+k,'+ New '+k,'link')).join('')+'</div>'+
 '<fieldset class="states"><legend>Activity type</legend><div>'+choices('type',types,custom('type',r?.typeId)?r.typeId:r?.type||'Work')+'</div></fieldset>'+
 '<datalist id="categories">'+categories.map(c=>'<option value="'+esc(c)+'"></option>').join('')+'</datalist>'+
 '<fieldset class="states"><legend>Status</legend><div>'+states+'</div><small id="stateHelp" aria-live="polite"></small></fieldset>'+
 '<div class="grid dates">'+timeField('start','Start',start)+timeField('end','End',end)+'</div>'+
 '<label>Notes<textarea name="notes" maxlength="3000" rows="3" placeholder="Add details if needed">'+esc(r?.notes)+'</textarea></label>'+
 '<input type="hidden" name="id" value="'+esc(continuing?newId():r?.id||newId())+'">'+
 (continuing||r?.resumedFrom?'<input type="hidden" name="resumedFrom" value="'+esc(continuing?r.id:r.resumedFrom)+'">':'')+
 '<div class="flex">'+(r&&!continuing?btn('delete|'+r.id,'Delete activity…','link bad'):btn('cancel','Cancel','link'))+
 submit(ic('eye',17)+'　 Review activity')+'</div></form>'
 const side='<h2>Before you save</h2><div id="metrics" aria-live="polite"></div><button class="main" form="activity">Review activity</button>'
 workScreen(mode?mode+' activity':r?'Edit activity':'New activity',dateLabel(date,false)+'    /    Eastern time',fields,side,'Overlapping activities',overlapHelp+' Starting another activity keeps existing timers running.')
 const form=$('#activity'),f=form.elements
 form.source={original:r,mode,gap}
 const hints={
  'Pending':'Leave both times empty for a plan. A start alone counts until midnight on an open day. Use In Progress for an overnight timer.',
  'In Progress':'The timer runs from Start until you hold or finish it.',
  'On Hold':'Set the time you paused. Resume later without counting the gap.',
  'Completed':'Enter the actual end time or use Now.',
  'Cancelled':'Time already spent still counts. Leave both times blank if never started.'
 }
 function update(){
   const status=baseState(f.state.value)
   $('#stateHelp').textContent=hints[status]
   let length='—'
   try{
    const a=f.start.value?minute(f.start.value):null
    const b=f.end.value?minute(overnight(f.start.value,f.end.value)):null
    if(a!==null&&b!==null)length=b>a?fmt(b-a):'Check times'
    else if(a!==null)length=status==='In Progress'?(inDay&&a<=nowMin()?fmt(nowMin()-a)+' so far':'Open'):status==='Pending'?fmt(elapsed({start:f.start.value,state:status},d,nowMin())):'Enter end'
    else if(b!==null)length='Enter start'
   }catch{length='Check times'}
   $('#metrics').innerHTML=metric('Status',status)+metric('Start',f.start.value?clock(f.start.value):'—')+metric('End',f.end.value?clock(f.end.value)+(overnight(f.start.value,f.end.value).slice(0,10)!==date?' · '+overnight(f.start.value,f.end.value).slice(0,10):''):'—')+metric('Duration',length)
 }
 let suggestedStart=!r&&!gap
 form.oninput=e=>{
   if(e.target===f.start)suggestedStart=false
   if(e.target===f.category && f.category.value.trim()){
     const category=f.category.value.trim().toLowerCase()
     const prior=days().flatMap(d=>d.items).find(item=>item.category?.toLowerCase()===category)
     const matched=lookupCategory(category)?.base||Object.entries(defaults).find(([k])=>k.toLowerCase()===category)?.[1]||prior?.type
     if(matched)f.type.value=matched
   }
   if(e.target===f.end && f.end.value && f.state.value==='In Progress')f.state.value='Completed'
   if(e.target.name==='state'){
    if(f.state.value==='In Progress'){
      f.end.value=''
      if(!f.start.value)f.start.value=newStart
    }
    if(['Pending','Cancelled'].includes(baseState(f.state.value))&&suggestedStart&&!f.end.value)f.start.value=''
    if(!f.start.value&&suggestedStart&&['Completed','On Hold'].includes(baseState(f.state.value)))f.start.value=newStart
   }
   update()
 }
 form.querySelectorAll('[data-now],[data-clear]').forEach(button=>button.onclick=()=>{
    const input=f[button.dataset.now||button.dataset.clear]
    // Input handling finishes a running timer and preserves Hold, Cancelled and custom states.
    input.value=button.dataset.now?stamp(nowMin()):''
    input.dispatchEvent(new Event('input',{bubbles:true}))
 })
 update()
 if(!mode)f.name.focus({preventScroll:true})
}
function bounds() {
    const d = day();
    if(isDemoDate()&&d.wake&&!d.sleep&&view==='Today'){reviewDay({...d,sleep:'2026-12-21T22:30'});return}
    editBounds()
}
function editBounds(d=day()){
    const bound=(k,title)=>'<div>'+field(k,title,d[k],'datetime-local')+'<div class="timeActions">'+btn('boundNow|'+k,'Now')+btn('boundClear|'+k,'Clear')+'</div></div>'
    openModal('Waking day','<form id="bounds" class="stack">'+select('status','Day status',statuses,d.status)+'<small>Day off and Vacation exclude work from productive time. Half day uses actual time.</small>'+bound('wake','Wake-up')+bound('sleep','Bedtime')+'<small>Leave bedtime blank to keep the day open. An earlier bedtime clock means the next morning. Without wake-up, totals stay at zero.</small>'+submit('Review day')+btn('markRange','Set status for multiple dates','link')+'</form>')
}
function reviewDay(d) {
    if (!d.sleep) {
        validate(d);
        review('Review day', d, d.status + (d.wake?' · Wake at '+d.wake.replace('T',' '):' · Wake missing. Totals will be zero.') + (day().sleep ? '\nPreviously completed activities will stay closed.' : ''));
        return;
    }
    const open = d.items.filter(running);
    const updated = closeDay(d, d.sleep);
    pending = { id: date, body: updated, bounds:d };
    const ready=totals(updated)
    const controls='<h2>From wake-up to bedtime</h2><div class="grid"><div><p>Wake · '+pretty(date)+'</p><b>'+(d.wake?clock(d.wake):'Missing · totals stay zero')+'</b></div><div><p>Sleep · '+pretty(d.sleep.slice(0,10))+'</p><b>'+clock(d.sleep)+'</b></div></div>'+
      '<form id="close"><h3>Finish open activities</h3>'+ (open.map(r=>'<div class="endrow">'+mark(catIcon(r),kindIndex(r))+field('finish-'+r.id,esc(r.name)+' · from '+clock(r.start),d.sleep,'datetime-local','required')+'</div>').join('')||'<p>No timers need closing.</p>')+
      '<h3>Gaps to review</h3><div id="gaps"></div>'+btn('reviseBounds','Edit wake-up or bedtime','link')+'</form>'+
      '<div class="inset"><b>'+ic('mail')+'　Daily recap</b><p>After saving, open Reports to review your bedtime email. Closing here keeps email approval manual.</p></div>'
    const side='<h2>Ready to close?</h2><b>'+d.status+'</b><p>Approval will finish the open activities at the times you choose and save bedtime. Remaining gaps count as buffer.</p><div id="metrics"></div><button class="main" form="close">'+ic('check',18)+'　 Approve & close day</button>'
    workScreen('Close your day',dateLabel(date,false)+'    /    Review before saving',controls,side,'Going to bed past midnight?','The report belongs to the day you woke up. Choose tomorrow’s date for a bedtime after midnight.')
    const sync=()=>{
      const edits=val($('#close'))
      try{
       const current=validate({...updated,items:updated.items.map(r=>Object.hasOwn(edits,'finish-'+r.id)?{...r,end:edits['finish-'+r.id]}:r)})
       const {values,runs}=totals(current)
       $('#metrics').innerHTML=metric('Time awake',fmt(ready.awake))+metric('Productive',fmt(values[0]))+metric('Personal & breaks',fmt(values[1]))+metric('Time travelled',fmt(values[2]))+metric('Delivery',fmt(values[3]))+metric('Open activities',open.length)+metric('Unlogged time',fmt(values[4]))+metric('Report date',pretty(date))
       $('#gaps').innerHTML=runs.filter(g=>g.k===4).map(g=>metric(clock(stamp(g.a))+' – '+clock(stamp(g.b)),fmt(g.b-g.a))).join('')||'<p>No gaps in this day.</p>'
       $('#error').textContent=''
      }catch(e){$('#error').textContent=e.message}
    }
    $('#close').oninput=sync
    sync()
}
let voiceDrafts=[]
function batchReview(){
 if(!preview)return
 date=today();render()
 if(!voiceDrafts.length)voiceDrafts=day().items.filter(r=>['demo-1','demo-2','demo-3'].includes(r.id)).map((r,i)=>({...r,selected:true,notes:r.notes||['Arrived in Philadelphia at 9:30 AM.','Spoke with the supplier during the trip.','Packed rice orders after arriving in Philadelphia.'][i]}))
 const entries=voiceDrafts.map((r,i)=>`<div class="draft"><input type="checkbox" aria-label="Select ${esc(r.name)}" data-index="${i}" ${r.selected?'checked':''}><div><h3>${esc(r.name)}</h3><b>${period(r)}　 /　 ${r.type}</b><p>${esc(r.notes)}</p></div>${btn('editDraft|'+i,'Edit','link')}</div>`).join('')
 const content='<div class="flex voice">'+mark('mic')+'<div><h3>Your voice note</h3><small>English transcript　 ·　 18 seconds</small></div></div><div class="inset">“I left for Philadelphia at 7:30, got there at 9:30, spoke with the supplier from 8:30 to 9, then packed the rice orders until 12:30.”</div>'+top(voiceDrafts.length+' proposed activities',btn('selectDrafts','Select all','link'))+entries+btn('add','Type instead','')
 const side='<h2>Before you save</h2><p>Approve one entry or the whole batch. This sample updates matching timeline rows. Unchecked changes stay in drafts.</p><div id="metrics"></div>'+btn('applyDrafts','Approve','main')
 workScreen('Review activities','Voice note received from Telegram    /    Sample draft',content,side,'Overlap preserved','The trip and call stay on your timeline. Shared minutes count toward work once.')
 modal.querySelectorAll('.draft input').forEach(el=>el.onchange=()=>{voiceDrafts[+el.dataset.index].selected=el.checked;draftStats()})
 draftStats()
}
function draftStats(){
 const chosen=voiceDrafts.filter(r=>r.selected)
 const {values}=dayStats({...day(),items:chosen})
 $('#metrics').innerHTML=metric('Date',pretty(date))+metric('Selected',chosen.length+' of '+voiceDrafts.length)+metric('Productive',fmt(values[0]))+metric('Time travelled',fmt(values[2]))+metric('Delivery',fmt(values[3]))
 const button=modal.querySelector('[data-act="applyDrafts"]')
 button.disabled=!chosen.length
 button.textContent='Approve '+chosen.length+(chosen.length===1?' activity':' activities')
}

async function action(value) {
    const [k, a, id] = value.split('|');
    switch (k) {
        case 'syncAgent':modal.close();await loadAssistant();render();say('Records refreshed.');break
        case 'changeWebsite':
          await bridgeCall('website_access',{enabled:a==='on',paired:integration.links.hermes.created})
          modal.close();await loadAssistant();render()
          say(integration.websiteAccess?'Website data access enabled.':'Back to limited sharing.');break
        case 'changeSmart':
          await bridgeCall('smart',{enabled:a==='on',paired:integration.links.hermes.created})
          modal.close();await loadAssistant();render()
          say(integration.smart?'Smart approval enabled.':'Automatic saves are off.');break
        case 'undoPreview':{
          const row=integration.history.find(r=>r.id===a&&r.undoable)
          if(!row)throw Error('Refresh Assistant to see your latest save.')
          openModal('Undo automatic save?', '<p>'+esc(row.summary)+'</p><p>Restore the previous '+(row.target==='tasks'?'task list':'timeline for '+esc(row.target))+'. Emails already queued or sent stay unchanged.</p>'+btn('undoSave|'+a,'Confirm undo','bad'))
          break
        }
        case 'undoSave':
          await bridgeCall('undo',{id:a});modal.close();await loadAssistant();render()
          say('Automatic save undone.');break
        case 'linkService':await servicePanel(a);break
        case 'mailScript':await mailScript();break
        case 'makeKey':await makeKey(a);break
        case 'copySetup':await navigator.clipboard.writeText($('#pairValue').value);say('Copied. Clear your clipboard after setup.');break
        case 'stopKey':openModal('Disconnect '+serviceName(a)+'?', '<p>Stop this key immediately.'+(a==='mail'?' Unsent queued emails will be cancelled. Remove the Google trigger too.':' Pending drafts stay available.')+'</p>'+btn('revokeKey|'+a,'Confirm disconnect','bad'));break
        case 'revokeKey':await bridgeCall('revoke',{service:a});modal.close();integration=await bridgeCall('list');render();say('Disconnected.');break
        case 'inspectDraft':await inspectDraft(a);break
        case 'discardDraft':openModal('Discard this proposal?', '<p>Your saved entries stay unchanged.</p>'+btn('rejectDraft|'+a,'Discard draft','bad'));break
        case 'rejectDraft':await finishDraft(a,false);break
        case 'approveDraft':await finishDraft(a,true);break
        case 'previewMail':await previewMail();break
        case 'queueMail':await bridgeCall('queue',reviewing);reviewing=null;modal.close();say('Queued. Check Assistant for submission status.');break
        case 'dismissRenew':reauth.close();break
        case 'menu':openModal('Hakeem','<nav>'+nav.map(([s,im])=>btn('nav|'+s,ic(im)+s)).join('')+btn('nav|Search','Search')+btn('profile','Profile')+'</nav>');break;
        case 'mobile':document.body.classList.toggle('phoneMode');modal.close();render();document.documentElement.scrollTop=0;break;
        case 'day':date=a;view='Timeline';modal.close();render();break;
        case 'reset':location.reload();break;
        case 'connections':openModal('Connections',connections());break;
        case 'upload':if(!$('#file')){view='Import data';render()}$('#file').click();break;
        case 'findNotes':filter={q:a};view='Search';render();$('#find [name=q]').focus();break
        case 'profile':profilePanel();break
        case 'fromEditor':savedEditor={...$('#activity').source,draft:val($('#activity'))};editList(a);break
        case 'addLabel':savedEditor=null;editList(a,id);break
        case 'returnEditor':returnEditor();break
        case 'removeLabel':{
            const x=custom(a,id)
            const n=days().flatMap(d=>d.items).filter(r=>r[a+'Id']===id).length
            listReview(lists().filter(t=>t.id!==id),'Remove '+x.label+'? '+n+' entries will use '+(a==='category'?'Operations':a==='status'?'Pending':x.base)+'. Their times will stay saved.')
            break
        }
        case 'startTask':{
            const t=tasks().find(x=>x.id===a)
            if(getDay(currentDay()).sleep)throw Error('This day is closed. Clear bedtime before starting another timer.')
            date=currentDay();view='Timeline';render();activity()
            const f=$('#activity').elements
            f.name.value=t.name.slice(0,160); f.notes.value=t.notes||'';if(t.name.length>160)say('Shorten the activity title to 160 characters. The full task stays saved.')
            $('#activity').insertAdjacentHTML('beforeend',field('taskId','',t.id,'hidden'))
            break
        }
        case 'boundNow':case 'boundClear':{
            const f=$('#bounds').elements
            if(k==='boundClear')f[a].value=''
            else if(a==='wake')f[a].value=date+'T'+stamp(nowMin()).slice(11)
            else f.sleep.value=isLive(day(),nowMin())?stamp(nowMin()):overnight(f.wake.value,date+'T'+stamp(nowMin()).slice(11))
            break
        }
        case 'cal':pickCalendar(a);break
        case 'step':case 'pick':date=k==='step'?nextDate(date,Number(a)):a;modal.close();render();break
        case 'markRange':setRange();break
        case 'writeRange':await writeRange();break
        case 'moveLedger':date=shiftMonth(date,Number(a)*(annual?12:1));render();break
        case 'inspect':case 'drill':{
            const prev=$('.gridScroll').scrollLeft
            date=a;if(k==='drill')annual=false;render()
            $('.gridScroll').scrollLeft=prev
            const chosen=$('.weekPick .chosen')
            if(chosen)chosen.parentNode.scrollLeft=chosen.offsetLeft-chosen.parentNode.clientWidth/2
            break
        }
        case 'periodExport':exportPeriod(a);break
        case 'gap':activity(null,'',{start:stamp(+a),end:stamp(+a+Number(id))});break;
        case 'quickState':activity(day().items.find(r=>r.id===id),a);break;
        case 'taskDetail':{
          const t=tasks().find(x=>x.id===a)
          const active=days().flatMap(y=>y.items.filter(r=>running(r)&&r.taskId===t.id).map(r=>({r,y})))
          const start=active.length?btn('day|'+active[0].y.date,'View running timer'):t.done?'':btn('startTask|'+t.id,'Start timer')
          openModal('Review task','<p>'+esc(t.name)+'</p><small>'+esc(t.listName?t.listName+' · ':'')+esc(t.due||'No due date')+(describeTask(t)?' · '+esc(describeTask(t)):'')+'</small><p>'+esc(t.notes)+'</p>'+(active.length?'<p>This task has a running timer. Completing or removing the task leaves the timer running.</p>':'')+'<div class="actions">'+start+btn('editTask|'+t.id,'Edit task')+(t.done?'':btn('postpone|'+t.id,'Postpone'))+btn('moveTask|'+t.id,'Move task')+btn('toggle|'+t.id,t.done?'Reopen':'Complete','main')+btn('removeTask|'+t.id,'Remove','bad')+'</div>');break
        }
        case 'batch':batchReview();break
        case 'selectDrafts':voiceDrafts.forEach(r=>r.selected=true);batchReview();break
        case 'editDraft':{
          const r=voiceDrafts[+a]
          openModal('Edit draft','<form id="draftEdit" class="stack">'+field('name','Name',r.name,'text','required maxlength="160"')+field('start','Start',r.start,'datetime-local','required')+field('end','End',r.end,'datetime-local','required')+field('notes','Description',r.notes,'text','maxlength="3000"')+'<input type="hidden" name="index" value="'+a+'">'+submit('Update draft')+btn('batch','Back to review','link')+'</form>')
          break
        }
        case 'applyDrafts':{
          if(!preview)break
          const chosen=voiceDrafts.filter(r=>r.selected).map(({selected,...r})=>r)
          const changes=validate({...day(),items:[...day().items.filter(r=>!chosen.some(t=>t.id===r.id)),...chosen]})
          voiceDrafts=voiceDrafts.filter(r=>!r.selected)
          view='Timeline';await save(date,changes);break
        }
        case 'nav':
            modal.close();
            document.documentElement.scrollTop=0;
            if(!preview&&a==='Tasks'){await load();integration=await bridgeCall('list').catch(()=>null);if(view!=='Tasks'&&placeRecord?.city){hereMode=true;taskFilter=''}}
            if(!preview&&a==='Today')await refreshPlace()
            view = a;
            if (a==='Assistant'&&!preview){render();await loadAssistant()}
            if (a === 'Today'){
                date=currentDay()
            }
            render();
            break;
        case 'cancel':
            modal.close();
            break;
        case 'add':
            activity();
            break;
        case 'editBounds':editBounds();break;
        case 'reviseBounds':editBounds(pending.bounds);break;
        case 'bounds':
            bounds();
            break;

        case 'choose':
            pickCalendar(date);
            break;
        case 'edit':
            if(date!==a){date=a;render()}
            if(!day().items.some(x=>x.id===id))throw Error('This activity is no longer on this day.')
            activity(day().items.find(x => x.id === id));
            break;
        case 'delete':

            review('Confirm deletion', { ...day(), items: day().items.filter(r => r.id !== a).map(r=>r.resumedFrom===a?{...r,resumedFrom:undefined}:r) }, 'Remove ' + day().items.find(r => r.id === a).name + ' from ' + date + '? Other intervals will stay on the timeline.');
            break;
        case 'revise':savedEditor=pending.editor;returnEditor();break
        case 'confirm':
            await save(pending.id,pending.body)
            if(pending.selectList!==undefined){taskFilter=pending.selectList;hereMode=false;render()}
            else if(pending.back)returnEditor(pending.label)
            else if(pending.restore){date=pending.id;view='Timeline';render()}
            break;
        case 'range':
            filter = +a ? { from: nextDate(today(), 1 - Number(a)), to: today() } : {};
            render();
            break;
        case 'csv':
            exportCSV(false);
            break;
        case 'matches':
            exportCSV(true);
            break;
        case 'backup':
            download('Hakeem-backup-' + today() + '.json', JSON.stringify([...records.values()], null, 2), 'application/json');
            break;
        case 'html': {
            const article = document.querySelector('main').cloneNode(true);
            for (const x of article.querySelectorAll('button,form,.no-print,.banner'))
                x.remove();
            const style = 'body{font:16px/1.5 system-ui;color:#123839;margin:30px auto;padding:0 16px;max-width:800px}h1,h2{color:#086b5c}.flex,.row{display:flex;align-items:center;justify-content:space-between;gap:1em;border-bottom:1px solid #dce6e4;padding:9px 0}.row div{flex:1;overflow-wrap:anywhere}small{display:block;color:#516968}.dot{display:none}.totals,.emailrow{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;padding:12px 0;border-bottom:1px solid #ddd}.emailrow{grid-template-columns:1fr 2fr 1fr 1fr;overflow-wrap:anywhere}.email>small{margin:12px 0}.mobile,.toolbar{display:none}';
            const reportHTML = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hakeem report</title><style>' + style + '</style><body><b>HAKEEM</b>' + article.outerHTML + '</body></html>';
            download('Hakeem-' + (view === 'Search' ? 'history' : date) + '.html', reportHTML, 'text/html');
            break;
        }
        case 'print':
            window.print();
            break;
        case 'theme':
            theme = a;
            try{localStorage.setItem('hk-theme',theme)}catch{}
            appearance();
            render();
            break;
        case 'showCity':await pickCity();break
        case 'setCity':{
            const data=await bridgeCall('check_in',{city:a,version:placeRecord.version,ref:newId()})
            placeRecord=data
            taskFilter='';hereMode=true
            modal.close();render()
            say('Current city saved · '+data.city)
            break
        }
        case 'filterTasks':hereMode=a==='here';taskFilter=taskLists()[Number(a)-1]||'';render();break
        case 'newList':case 'manageList':{
            const edit=k==='manageList'
            openModal(edit?'Manage list':'New task list','<form id="taskListForm" class="stack">'+
              field('original','',edit?taskFilter:'','hidden')+
              field('listName','List name',edit?taskFilter:'','text','required maxlength="80"')+
              (edit?'<small>Renaming keeps all tasks and the current sharing setting.</small>':
               integration?.websiteAccess?'<small>Hermes has access to all lists, even empty ones.</small>':'<label class="remember"><input type="checkbox" name="share" checked> Share with Hermes in limited mode</label><small>Hermes and its model provider can see titles, due dates, status and task IDs, including future tasks. Full website access includes notes and all lists regardless of this choice.</small>')+
              submit(edit?'Review rename':'Review list')+(edit?btn('deleteList','Delete list','link bad'):'')+'</form>')
            break
        }
        case 'deleteList':{
            const retained=tasks().filter(t=>t.listName===taskFilter).length
            review('Delete list?',changeList(settingsBody(),taskFilter,null),'Remove “'+taskFilter+'” and keep all '+retained+' tasks unfiled. No tasks will be deleted.','tasks')
            pending.selectList=''
            break
        }
        case 'taskAccess':{
            if(!taskLists().includes(taskFilter))throw Error('Select a named list first.')
            const visible=sharedNames(),shared=visible.includes(taskFilter)
            const sharedTaskLists=shared?visible.filter(n=>n!==taskFilter):[...visible,taskFilter]
            review(shared?'Stop sharing this list?':'Share with Hermes?',{...settingsBody(),sharedTaskLists},
              taskFilter+' · '+(shared?'Limited lookups will stop. Full website access still includes this list. Copies in past chats may remain.':'Allow Hermes and its model provider to see the list name, task titles, due dates, completion status and task IDs for current and future entries on this list. Full website access also includes notes. With smart approval, Hermes can add and complete tasks here.'),'tasks')
            break
        }
        case 'moveTask':{
            const task=tasks().find(t=>t.id===a)
            if(!task)throw Error('Refresh Tasks to see the latest changes.')
            const destinations=['',...taskLists()].filter(n=>n!==(task.listName||''))
            openModal('Move task','<p>'+esc(task.name)+'</p>'+(destinations.length?
              '<form id="moveTaskForm" class="stack">'+field('taskId','',task.id,'hidden')+
              '<label>Move to<select name="destination" required><option value="">Choose a destination</option>'+
              destinations.map((n,i)=>'<option value="'+i+'">'+esc(n||'Unfiled')+' · '+(integration?.websiteAccess||sharedNames().includes(n)?'Shared with Hermes':'Excluded in limited mode')+'</option>').join('')+
              '</select></label>'+submit('Review move')+'</form>':'<p>Create a list or use Edit task to enter a new list name.</p>')+
              btn('editTask|'+task.id,'Edit task and list name','link'))
            break
        }
        case 'postpone':{
            const task=tasks().find(t=>t.id===a&&!t.done)
            if(!task)throw Error('Open the current task first.')
            const base=task.due&&task.due>today()?task.due:today()
            openModal('Postpone task','<form id="postponeTask" class="stack"><p>'+esc(task.name)+'</p>'+
              field('taskId','',a,'hidden')+field('due','Move to',nextDate(base),'date','required min="'+nextDate(base)+'"')+
              '<small>Keep all other details. No notification will be sent.</small>'+submit('Review')+'</form>')
            break
        }
        case 'newTask':case 'editTask':{
            const t=k==='editTask'?tasks().find(t=>t.id===a):null
            openModal(t?'Edit task':'Personal task','<form id="task" class="stack">'+
              (t?field('taskId','',t.id,'hidden'):'')+field('name','Name',t?.name,'text','required maxlength="200"')+
              field('listName','List or place (optional)',t?t.listName:taskFilter,'text','list="savedLists" maxlength="80" placeholder="Home, next visit or meeting"')+'<datalist id="savedLists">'+[...new Set([...taskLists(),...suggestedLists])].map(n=>'<option value="'+esc(n)+'"></option>').join('')+'</datalist>'+
              '<small>New list names are shared with Hermes automatically. Leave the list blank for an unfiled task.</small>'+
              divider(field('due','Due date',t?.due,'date'),field('dueTime','Time (Eastern)',t?.dueTime,'time'))+
              divider(taskSelect(t,'priority','Priority','No priority'),field('category','Category',t?.category,'text','maxlength="80"'))+
              divider(taskSelect(t,'repeat','Repeat','Never'),taskSelect(t,'arrivalCity','On arrival in','Any city'))+
              '<small>Repeats advance on completion. Arrival filters by confirmed city. Dates and times do not schedule alerts.</small><label>Notes<textarea name="notes" maxlength="3000">'+esc(t?.notes)+'</textarea></label>'+submit('Review')+'</form>')
            break
        }
        case 'toggle':
        case 'removeTask': {
            const row = tasks().find(r => r.id === a);
            review('Review task', k === 'toggle' ? tasks().map(r => r === row ? { ...row, done: !row.done,completedOn:row.done?undefined:today() } : r) : tasks().filter(r => r !== row), (k === 'removeTask' ? 'Remove ' : row.done ? 'Reopen ' : 'Complete ') + row.name + '?', 'tasks');
            break;
        }
        case 'reload':
            await load();modal.close();say('Latest records loaded.');
            render();
            break;
        case 'retrySession':await resumeSession();break
        case 'logout': {modal.close();rangeDraft=[];savedEditor=null;date=today();view='Today';
            if(!agentBrowser)try{localStorage.setItem('hk-signout',String(Date.now()))}catch{}
            const done = api('POST', { logout: true });
            signedIn=false;integration=null;reviewing=null;taskFilter='';placeRecord=null;hereMode=true;
            displayName='Owner';annual=false;document.body.classList.remove('phoneMode');
            records.clear();
            pending = null;
            filter = {};
            modal.innerHTML = '';
            login();
            try { await done; if(agentBrowser)await connectAgent();else localStorage.removeItem('hk-signout') }
            catch { say('Could not confirm sign-out. Reconnect and reload before leaving this device.') }
            break;
        }
    }
}
async function submitForm(form) {
    const values = val(form);
    // Chrome exposes input[name=id] as form.id. Read the attribute directly.
    switch (form.getAttribute('id')) {
        case 'profileForm':
            if(!values.profile.trim())throw Error('Enter a name.')
            review('Review profile',{...settingsBody(),profile:values.profile.trim()},'Show your name as '+values.profile+'?','tasks');break
        case 'dayRange':{
            rangeDraft=statusRange(values.from,values.to,values.status,s=>records.get(s)?.body||empty(s))
            rangeDraft.forEach(validate)
            openModal('Review '+rangeDraft.length+' dates','<p>Set '+values.status+' from '+pretty(rangeDraft[0].date)+' through '+pretty(rangeDraft.at(-1).date)+'? Wake, sleep and activities stay unchanged.</p><div id="rangeProgress"></div>'+btn('writeRange','Approve & save','main'))
            break
        }
        case 'editList':{
            const x={...values,id:values.id||newId(),label:values.label.trim()}
            const original=custom(x.kind,x.id)
            x.base=x.base||original?.base
            listReview([...lists().filter(t=>t.id!==x.id),x],(original?'Change '+original.label+' to ':'Add ')+x.label+' · '+x.base,x)
            break
        }
        case 'activate':{
            if(values.password!==values.confirm)throw Error('The passwords must match.')
            await api('POST',{activate:true,password:values.password})
            invitation='';login();say('Password saved. Sign in with your email.');break
        }
        case 'renew':{
            await signIn(values)
            reauth.close()
            const msg='Signed in. Retry your last action.'
            if(modal.open)$('#error').textContent=msg
            else say(msg)
            break
        }
        case 'login':
            await signIn(values)
            await load();
            render();
            break;
        case 'choose':
            minute(values.date+'T12:00')
            date = values.date;
            if(!['Today','Timeline','Reports','History'].includes(view))view='Timeline'
            modal.close();
            render();
            break;
        case 'quick':case 'find':
            view='Search';
            search(days(), values);
            filter = values;
            render();
            break;
        case 'draftEdit':{
            const {index,...fields}=values
            const draft={...voiceDrafts[+index],...fields}
            validate({...day(),items:[draft]})
            voiceDrafts[+index]=draft
            batchReview();break
        }
        case 'activity': {
            const d=day(), old=d.items.find(x=>x.id===values.id)
            values.end=overnight(values.start,values.end)
            const formDraft={...values}
            values.name=values.name.trim()
            values.category=values.category.trim()
            toEntry(values)
            if(old?.taskId)values.taskId=old.taskId
            if(values.resumedFrom&&!values.taskId){const parent=d.items.find(t=>t.id===values.resumedFrom);if(parent?.taskId)values.taskId=parent.taskId}
            if(old && stateOf(old)==='On Hold' && values.state==='In Progress')
                throw Error('Use Resume in Timeline to keep the pause out of your worked time.')
            if(values.resumedFrom&&!old){
                const prior=d.items.find(t=>t.id===values.resumedFrom)
                if(stateOf(prior)==='On Hold')resumeEntry(prior,values.start,values.id)
                else if(stateOf(prior)==='Pending' && prior.end && minute(values.start)>=minute(prior.end))values.resumedFrom=prior.id
                else throw Error('Start at or after the previous end time.')
            }
            const changes=validate({...d,items:[...d.items.filter(r=>r.id!==values.id),values]})
            const summary=r=>[r.name+' · '+typeName(r)+(r.category?' · '+r.category:'')+' · '+stateName(r),r.start?pretty(r.start.slice(0,10))+' · '+period(r)+' · '+lengthLabel(r,changes):'No time logged',r.notes].filter(Boolean).join('\n')
            const metrics=dayStats(changes).values
            const info=(!d.wake?'Wake time missing. Totals stay at zero until you add it.\n':away(d)?'Work is excluded on this day.\n':'')+(old?'Previous\n'+summary(old)+'\n\nProposed\n':'')+summary(values)+'\n\n'+buckets.slice(0,4).map((k,i)=>k+'  '+fmt(metrics[i])).join('   ·   ')
            review(old?'Review correction':'Review activity',changes,info)
            modal.querySelector('.actions [data-act="cancel"]').outerHTML=btn('revise','Back to edit')+btn('cancel','Cancel')
            pending.editor={...form.source,draft:formDraft}
            break;
        }
        case 'bounds':
            values.sleep=overnight(values.wake,values.sleep);reviewDay({ ...day(), ...values });
            break;
        case 'close': {
            const d = pending.body;
            await save(date, validate({ ...d, items: d.items.map(r => Object.hasOwn(values,'finish-'+r.id) ? { ...r, end: values['finish-'+r.id] } : r) }));
            if(!preview)say('Day closed. Open Reports to review your bedtime email.')
            break;
        }
        case 'moveTaskForm':{
            const task=tasks().find(t=>t.id===values.taskId)
            const destinations=['',...taskLists()].filter(n=>n!==(task?.listName||''))
            const destination=destinations[values.destination]
            if(!task||typeof destination!=='string')throw Error('Choose a destination.')
            const updated=tasks().map(t=>t===task?{...t,listName:destination}:t)
            const visibility=integration?.websiteAccess||sharedNames().includes(destination)?'Shared with Hermes':'Excluded in limited mode'
            review('Move task?',updated,task.name+' · '+(task.listName||'Unfiled')+' → '+(destination||'Unfiled')+' · '+visibility,'tasks')
            pending.selectList=destination
            break
        }
        case 'taskListForm':{
            const name=values.listName.trim(), original=values.original
            const updated=original?changeList(settingsBody(),original,name):newList(settingsBody(),name,integration?.websiteAccess||!!values.share)
            review(original?'Rename list':'Create list',updated,(original?original+' → ':'')+name+' · '+(integration?.websiteAccess||updated.sharedTaskLists.includes(name)?'Shared with Hermes':'Excluded in limited mode'),'tasks')
            pending.selectList=name
            break
        }
        case 'postponeTask':{
            const task=tasks().find(t=>t.id===values.taskId&&!t.done)
            if(!task||values.due<=(task.due>today()?task.due:today()))throw Error('Choose a later date.')
            const updated={...task,due:values.due}
            delete updated.repeatDay
            checkTask(updated)
            review('Postpone task',withTasks(settingsBody(),tasks().map(t=>t===task?updated:t)),task.name+' · '+pretty(updated.due)+' '+describeTask(updated),'tasks')
            break
        }
        case 'task':{
            const {taskId,...fields}=values
            fields.category=(fields.category||'').trim()
            checkTask(fields)
            fields.name=fields.name.trim()
            fields.listName=fields.listName.trim()
            if(fields.due)minute(fields.due+'T12:00')
            if (!fields.name)
                throw Error('Enter a task name.');
            const updated=taskId?tasks().map(t=>t.id===taskId?{...t,...fields}:t):[...tasks(),{...fields,done:false,id:newId()}]
            const prior=tasks().find(t=>t.id===taskId)
            if(prior&&(prior.due!==fields.due||prior.repeat!==fields.repeat))delete updated.find(t=>t.id===taskId).repeatDay
            if(prior&&prior.dueTime!==fields.dueTime)delete updated.find(t=>t.id===taskId).repeatClock
            const next=withTasks(settingsBody(),updated)
            review('Review task',next,(fields.listName?fields.listName+(integration?.websiteAccess||next.sharedTaskLists.includes(fields.listName)?' · Shared with Hermes':' · Excluded in limited mode')+'\n':'')+fields.name+' · '+(fields.due||'No deadline')+' · '+[describeTask(fields),fields.notes].filter(Boolean).join(' · '),'tasks')
            break
        }
        default:throw Error('Could not identify this form. Your changes have not been saved.')
    }
}
async function run(fn) {
    if (busy)
        return;
    busy = true;
    try {
        await fn();
    }
    catch (e) {
        problem(e);
    }
    finally {
        busy = false;
    }
}
document.addEventListener('change',async e=>{
 if(e.target.id!=='file'||!e.target.files[0])return
 try{
   const file=e.target.files[0]
   if(file.size>15000000)throw Error('Choose a file under 15 MB.')
   const raw=await file.text()
   if(!e.target.isConnected||!preview&&!signedIn)return
   const backup=JSON.parse(raw)
   if(!Array.isArray(backup))throw Error('Choose a Hakeem JSON backup.')
   // A missing custom list must not silently change a completed activity into a pending plan.
   const sourceLists=backup.find(r=>r?.id==='tasks')?.body?.lists||[]
   checkLists(sourceLists)
   const available=backup.filter(r=>r?.id&&r.id!=='tasks'&&!records.has(r.id)&&r.body?.date===r.id).map(r=>{
     const d=resolveDay(validate(r.body),sourceLists)
     for(const row of d.items){
       for(const kind of ['category','status','type']){
         const key=kind+'Id'
         if(row[key]&&!custom(kind,row[key]))delete row[key]
       }
     }
     return validate(resolveDay(d,lists()))
   })
   if(!available.length)throw Error('No missing days found. Existing records are unchanged.')
   openModal('Choose a missing day',available.map((d,i)=>btn('restore|'+i,esc(d.date)+' · '+d.items.length+' entries')).join(' '))
   modal.querySelectorAll('[data-act^="restore"]').forEach((el,i)=>{el.onclick=ev=>{
     ev.stopPropagation()
     const d=available[i]
     review('Restore '+d.date+'?',d,d.status+' · '+(d.wake||'No wake')+' – '+(d.sleep||'Open')+'\nOnly this day will be added. Tasks and settings stay unchanged. Unavailable custom types and statuses use their base values.\n'+d.items.map(r=>r.name+' · '+period(r)+' · '+typeName(r)+' · '+stateName(r)).join('\n'),d.date);pending.restore=true
   }})
 }catch(error){problem(error)}
 e.target.value=''
})
modal.addEventListener('cancel',e=>{
 if(busy){e.preventDefault();return}
 if(savedEditor&&modal.querySelector('[data-act="returnEditor"]')){e.preventDefault();returnEditor()}
})
document.addEventListener('submit', e => { e.preventDefault(); run(() => submitForm(e.target)); });
document.addEventListener('click', e => {
    const button = e.target.closest('button[data-act]');
    if (button)
        run(() => action(button.dataset.act));
});
// Keep timers current without interrupting a draft or moving keyboard focus.
if (!preview) setInterval(()=>{
    if (signedIn && !busy && !modal.open && !document.hidden && !$('#login, #activate, #reauth[open]') &&
        (['Today','Timeline','Reports','Dashboard'].includes(view) && (view==='Dashboard'||!day().sleep)) &&
        document.activeElement===document.body) render()
}, 30000)
const lists=()=>records.get('tasks')?.body?.lists||[]
const getDay=s=>resolveDay(records.get(s)?.body||empty(s),lists())
const typeName=r=>r.typeLabel||r.type
const stateName=r=>r.statusLabel||stateOf(r)
const sharedNames=()=>records.get('tasks')?.body?.sharedTaskLists||[]
const settingsBody=()=>({tasks:tasks(),taskListNames:taskLists(),sharedTaskLists:sharedNames(),lists:lists(),profile:records.get('tasks')?.body?.profile||''})
const custom=(kind,key)=>lists().find(x=>x.kind===kind&&x.id===key)
const lookupCategory=key=>lists().find(x=>x.kind==='category'&&x.label.toLowerCase()===key.toLowerCase())
const baseState=value=>custom('status',value)?.base||value
let savedEditor=null
function editList(kind,id=''){
 const existing=custom(kind,id)
 const options=kind==='status'?['Pending','Completed','Cancelled']:types
 const base=existing?.base||options[0]
 openModal((existing?'Edit ':'Add ')+kind,'<form class="stack" id="editList">'+
 field('label','Name',existing?.label,'text','required maxlength="80"')+
 (kind==='category'||!existing?select('base',kind==='category'?'Default type':'Counts as',options,base):'<small>Counts as '+esc(base)+'</small>')+
 '<input type="hidden" name="kind" value="'+kind+'"><input type="hidden" name="id" value="'+id+'">'+
 (kind==='category'?'<small>Changing the default affects new choices. Existing activities keep their type.</small>':'<small>Use the built-in In Progress and On Hold controls for timers.</small>')+
 submit('Review')+(existing?btn('removeLabel|'+kind+'|'+id,'Remove '+kind,'link bad'):'')+'</form>')
 if(savedEditor)modal.querySelectorAll('[data-act="cancel"]').forEach(b=>{b.dataset.act='returnEditor';b.textContent='Back to activity'})
}
function listPanel(){
 return card('<h2>Activity lists</h2><p>Built-in choices stay available. Set defaults here or change the type on just one activity.</p>'+
 ['category','type','status'].map((kind,i)=>'<div class="listTools">'+top(['Categories','Types','Statuses'][i],btn('addLabel|'+kind,'+ Add '+kind,'link'))+
 '<small>'+[Object.keys(defaults),types,activityStates][i].join(' · ')+'</small>'+
 lists().filter(x=>x.kind===kind).map(x=>btn('addLabel|'+kind+'|'+x.id,esc(x.label)+' · '+esc(x.base)+'　✎')).join('')+'</div>').join(''))
}
function returnEditor(label){
 const {draft,original,mode,gap}=savedEditor
 savedEditor=null
 activity(original,mode,gap)
 const f=$('#activity').elements
 for(const [key,v] of Object.entries(draft)){
   if(f[key])f[key].value=v
   else if(key==='taskId')$('#activity').insertAdjacentHTML('beforeend',field(key,'',v,'hidden'))
 }
 if(label){
    const key=label.kind==='status'?'state':label.kind
    f[key].value=key==='category'?label.label:label.id
    const changed=key==='category'?f.category:$('#activity input[value="'+label.id+'"]')
    changed.dispatchEvent(new Event('input',{bubbles:true}))
 }
 f.start.dispatchEvent(new Event('input',{bubbles:true}))
}
function listReview(next,msg,selected){
 checkLists(next)
 review('Review list change',{...settingsBody(),lists:next},msg,'tasks')
 if(savedEditor){
   pending.back=true;pending.label=selected
   modal.querySelectorAll('[data-act="cancel"]').forEach(b=>{b.dataset.act='returnEditor';b.textContent='Back to activity'})
 }
}
function toEntry(values){
 const cat=lookupCategory(values.category),type=custom('type',values.type),state=custom('status',values.state)
 if(cat)values.categoryId=cat.id
 if(type){values.typeId=type.id;values.type=type.base;values.typeLabel=type.label}
 if(state){values.statusId=state.id;values.state=state.base;values.statusLabel=state.label}
}
function profilePanel(){
 openModal('Personal space','<form id="profileForm" class="stack">'+field('profile','Display name',displayName,'text','required maxlength="60"')+submit('Review name')+'</form><p>Eastern time · Private account</p><div class="actions">'+btn('nav|Reports','Reports')+btn('nav|Settings','Settings')+(preview?btn('reset','Reset preview'):btn('logout','Sign out'))+'</div>')
}
const months=Array.from({length:12},(_,i)=>new Date(2024,i,1).toLocaleString('en-US',{month:'long'}))
let annual=false,rangeDraft=[]
function dateStatus(d){
 return d.status==='Working'&&!d.wake?'Not started':d.status
}
function helper(d){
 if(!d.wake)return 'Add wake-up to calculate totals. Saved activities keep their times.'
 const v=dayStats(d).values
 return (away(d)?'Work stays on the timeline and earns no productive time. Only empty gaps count as buffer. ':'')+
 (v[2]||v[3]?overlapHelp+' The bar shows each minute once. Don’t add the cards together.':away(d)?'':'Awake = productive + personal and breaks + buffer.')
}
function currentDay(){
 const current=getDay(today())
 if(current.wake||current.items.some(running))return today()
 return days().find(d=>d.date<today()&&isLive(d,nowMin()))?.date||today()
}
function dateTools(d){
 const live=days().filter(y=>y.date!==date&&y.items.some(running))
 return '<div class="dateTools no-print"><div>'+btn('step|-1','‹','step')+btn('choose',ic('calendar',17)+' '+pretty(date),'pick')+btn('step|1','›','step')+'</div><div>'+btn('editBounds',dateStatus(d)+' · Wake & sleep','link')+btn('markRange','Set date range','link')+'</div></div>'+
 live.map(y=>'<div class="carry">'+btn('day|'+y.date,'Running on '+pretty(y.date)+' · '+esc(y.items.filter(running).map(r=>r.name).join(', '))+' →','link')+'</div>').join('')
}
function monthSelectors(selected,yearView=false){
 const year=+selected.slice(0,4),m=+selected.slice(5,7)
 const years=Array.from(new Set([...Array.from({length:21},(_,i)=>year-10+i),...days().map(y=>+y.date.slice(0,4)),+today().slice(0,4)])).sort((a,b)=>a-b)
 return '<select aria-label="Month" name="month">'+(yearView?'<option value="0" '+(annual?'selected':'')+'>All months</option>':'')+
 months.map((s,i)=>'<option value="'+(i+1)+'" '+(m===i+1&&!(yearView&&annual)?'selected':'')+'>'+s+'</option>').join('')+'</select>'+
 '<select aria-label="Year" name="year">'+years.map(y=>'<option '+(year===y?'selected':'')+'>'+y+'</option>').join('')+'</select>'
}
function pickCalendar(selected){
 const dates=datesIn(selected.slice(0,7)),palette=['#9aaa6a','#8a7eb0','#b07a6a','#4f8aa8','#a68b9a']
 const names=[...statuses,'No entry']
 const cells=dates.map(s=>{
   const d=records.get(s)?.body, i=d?statuses.indexOf(d.status):4
   return '<button type="button" data-act="pick|'+s+'" aria-label="'+pretty(s)+' · '+names[i]+'" aria-pressed="'+(s===selected)+'">'+Number(s.slice(8))+'<i style="background:'+palette[i]+'"></i></button>'
 }).join('')
 openModal('Choose a day','<div id="calMonth" class="monthPick">'+btn('cal|'+shiftMonth(selected,-1),'‹')+monthSelectors(selected)+btn('cal|'+shiftMonth(selected,1),'›')+'</div><div class="cal">'+'Mon Tue Wed Thu Fri Sat Sun'.split(' ').map(s=>'<b>'+s+'</b>').join('')+'<span></span>'.repeat(weekday(dates[0]))+cells+'</div><div class="calKey">'+names.map((s,i)=>'<small><i style="background:'+palette[i]+'"></i>'+s+'</small>').join('')+'</div><form id="choose" class="monthPick">'+field('date','Go to date',selected,'date','required')+submit('Open day')+btn('pick|'+today(),'Today','link')+'</form>')
 $('#calMonth').onchange=()=>{
    const y=+$('#calMonth [name=year]').value,m=+$('#calMonth [name=month]').value
    pickCalendar(shiftMonth(selected,12*(y-Number(selected.slice(0,4)))+m-Number(selected.slice(5,7))))
 }
}
function setRange(){
 openModal('Set day status','<form id="dayRange" class="stack">'+select('status','Day status',statuses,day().status)+field('from','First date',date,'date','required')+field('to','Last date',date,'date','required')+'<small>Up to 62 dates. All activities, wake and sleep times stay saved. Day off and Vacation exclude work from productive time. Half day counts actual time.</small>'+submit('Review dates')+'</form>')
}
async function writeRange(){
 const count=rangeDraft.length
 modal.querySelector('[data-act="cancel"]').disabled=true
 modal.querySelector('[data-act="writeRange"]').disabled=true
 for(const [i,d] of rangeDraft.entries()){
    $('#rangeProgress').textContent='Saving '+(i+1)+' of '+count
    try{await save(d.date,d,true)}
    catch(err){
        render()
        openModal('Range interrupted','<p>'+i+' dates confirmed saved. Check '+pretty(d.date)+' before retrying. Later dates were skipped.</p><p>'+esc(err.message)+'</p>'+btn('reload','Refresh data'))
        if(err.expired)signInAgain()
        return
    }
 }
 date=rangeDraft[0].date; rangeDraft=[];modal.close();render();say(count+' dates updated.')
}
function ledgerData(){
 const key=date.slice(0,annual?4:7),dates=datesIn(key),parts=windows(dates,annual),now=nowMin()
 const stats=new Map(dates.map(s=>[s,summarize(getDay(s),now)]))
 const sum=ss=>combine(ss.map(s=>stats.get(s)))
 return {key,dates,parts,stats,sum,total:sum(dates)}
}
function detailLine(label,x){
 const [p,h,t,l,b,a]=x.hours,c=x.counts
 return '<b>'+label+' · '+fmt(a)+' awake</b><br>Productive '+fmt(p)+' ('+c[5]+' work) · Personal '+fmt(h)+' ('+c[6]+') · Travel '+fmt(t)+' · Delivery '+fmt(l)+' · Buffer '+fmt(b)+'<br>Pending '+c[2]+' ('+fmt(x.detail[0])+' work) · Cancelled '+c[3]+' ('+fmt(x.detail[1])+' work)'+(x.paint[5]?' · Excluded work shown in gray stripes':'')
}
function ledger(){
 const {key,dates,parts,stats,sum,total}=ledgerData()
 const index=parts.findIndex(ss=>ss.includes(date)),pick=parts[index]
 const groups=annual?parts:dates.map(d=>[d]),data=groups.map(sum)
 const peak=Math.max(1,...data.map(s=>s.hours[5]))
 const selected=annual?index:dates.indexOf(date)
 const labels=groups.map((g,i)=>annual?months[i]:pretty(g[0]))
 const split=data.map((s,i)=>{
   const bar=s.paint.map((m,k)=>m?'<i style="height:'+100*m/peak+'%;background:'+colors[k]+'"></i>':'').join('')
   return '<button type="button" aria-pressed="'+(i===selected)+'" aria-label="'+labels[i]+' · '+fmt(s.hours[5])+' awake" data-act="inspect|'+groups[i][0]+'"><span>'+bar+'</span>'+(annual?months[i].slice(0,3):i+1)+'</button>'
 }).join('')
 const table=parts.map((ss,i)=>{
    const x=sum(ss)
    return '<tr class="'+(index===i?'chosen':'')+'"><th>'+btn('drill|'+ss[0],annual?months[i]:'Week '+(i+1),'link')+'</th><td>'+ss[0].slice(5)+' – '+ss.at(-1).slice(5)+'</td>'+[...x.hours.map(fmt),...x.counts.slice(0,5)].map(v=>'<td>'+v+'</td>').join('')+'</tr>'
 }).join('')
 const list=annual?btn('drill|'+pick[0],'View '+months[index]+' weeks →','link'):
 '<div class="weekPick">'+pick.map(s=>btn('inspect|'+s,pretty(s).slice(0,3)+' '+Number(s.slice(8))+'<small>'+fmt(stats.get(s).hours[5])+' awake</small>',date===s?'chosen':'')).join('')+'</div>'
 const d=day()
 const markup='<div id="ledgerControls" class="monthPick">'+btn('moveLedger|-1','‹')+monthSelectors(date,true)+btn('moveLedger|1','›')+'</div>'
 const head=card(top((annual?'Year':'Monthly')+' ledger',markup)+
 '<div class="totals">'+total.hours.map((n,i)=>'<div><small>'+(i<5?dot(i):'')+hourTitles[i]+'</small><b>'+fmt(n)+'</b></div>').join('')+'</div>'+
 '<div class="countLine">'+countTitles.slice(0,5).map((s,i)=>'<span>'+s+' <b>'+total.counts[i]+'</b></span>').join('')+'</div><small>Travel and delivery keep their full durations. The chart colors each minute once. Status times are already logged.</small>')
 const graph=card('<h2>'+(annual?'Month by month':'Daily split')+'</h2><div class="chartScroll"><div class="splitChart" style="min-width:'+(annual?495:735)+'px">'+split+'</div></div><p id="detailLine" aria-live="polite">'+detailLine(labels[selected],data[selected])+'</p>')
 const breakdown=card('<h2>'+(annual?'Monthly':'Weekly')+' breakdown</h2><div class="gridScroll"><table class="ledgerGrid"><thead><tr>'+[annual?'Month':'Week','Range',...hourTitles,...countTitles.slice(0,5)].map(s=>'<th>'+s+'</th>').join('')+'</tr></thead><tbody>'+table+'</tbody></table></div>'+list)
 const detail=annual?'':card(top(dateLabel(date),btn('day|'+date,'Open timeline →','link'))+'<small>'+dateStatus(d)+' · '+(d.wake?clock(d.wake)+' – '+clock(d.sleep):'No wake time')+'</small>'+ (sorted(d).map(r=>itemRow(r,d)).join('')||'<p>No activities logged.</p>'))
 return head+graph+breakdown+detail+'<div class="actions">'+btn('periodExport|csv','Download CSV','main')+btn('periodExport|html','Download HTML')+btn('periodExport|print','Print / save PDF')+'</div>'
}
function bindLedger(){
 const pick=$('#ledgerControls')
 pick.onchange=()=>{
    const m=+pick.querySelector('[name=month]').value,y=+pick.querySelector('[name=year]').value
    annual=!m
    date=shiftMonth(date,12*(y-Number(date.slice(0,4)))+(m||Number(date.slice(5,7)))-Number(date.slice(5,7)))
    render()
 }
 const {parts,sum,stats}=ledgerData()
 const show=s=>{ $('#detailLine').innerHTML=annual?detailLine(months[+s.slice(5,7)-1],sum(parts[+s.slice(5,7)-1])):detailLine(pretty(s),stats.get(s)) }
 for(const b of document.querySelectorAll('.splitChart button')){
    b.onmouseenter=b.onfocus=()=>show(b.dataset.act.split('|')[1])
    b.onmouseleave=b.onblur=()=>show(date)
 }
 const scroller=$('.chartScroll'),picked=$('.splitChart [aria-pressed=true]')
 if(picked)scroller.scrollLeft=picked.offsetLeft-scroller.clientWidth/2
 for(const tr of document.querySelectorAll('.ledgerGrid tbody tr'))tr.onclick=e=>{if(!e.target.closest('button'))tr.querySelector('button').click()}
}
function exportPeriod(mode){
 const {key,dates,stats,parts,sum,total}=ledgerData()
 const values=x=>[...x.hours,...x.counts,...x.detail]
 const headings=['Wake date',...hourTitles.map(s=>s+' min'),...countTitles,'Pending work min','Cancelled work min']
 const entries=[['Wake date','Day status','Activity','Type','Category','Status','Start ET','End ET','Elapsed min','Notes']]
 const daily=[]
 for(const s of dates){
    const d=getDay(s)
    if(!records.has(s))continue
    daily.push([s,...values(stats.get(s)),d.status,d.wake,d.sleep])
    for(const r of sorted(d))entries.push([s,d.status,r.name,typeName(r),r.category,stateName(r),r.start,r.end,duration(r,d),r.notes])
 }
 const rollup=[['Period',...headings.slice(1)],[key,...values(total)],...parts.map(ss=>[ss[0]+' – '+ss.at(-1),...values(sum(ss))])]
 const sections=[rollup,[[...headings,'Day status','Wake ET','Sleep ET'],...daily],entries]
 if(mode==='csv')return download('Hakeem-'+key+'.csv',csv(sections.flatMap(t=>[...t,[]])),'text/csv;charset=utf-8')
 const readable=sections.slice(0,2).map(table=>table.map((line,i)=>[line[0],...(i?line.slice(1,7).map(fmt):hourTitles),...line.slice(7)]))
 const body='<h1>Hakeem · '+key+'</h1><p>Eastern time · Travel and delivery include simultaneous activities. Never add the columns to get awake time. Days off and vacation exclude productive work.</p>'+
 [...readable,entries].map((t,j)=>'<h2>'+['Overview','Logged days','Activities'][j]+'</h2><div style="overflow:auto"><table>'+t.map((r,i)=>'<tr>'+r.map(v=>i?'<td>'+esc(v)+'</td>':'<th>'+esc(v)+'</th>').join('')+'</tr>').join('')+'</table></div>').join('')
 const style='@page{size:landscape;margin:9mm}body{font:14px system-ui;color:#173935}h2{color:#176b5c}table{border-collapse:collapse;width:100%;font-size:12px}tr{break-inside:avoid}td,th{padding:6px;border-bottom:1px solid #ccd9d7;text-align:left;overflow-wrap:anywhere}th{background:#e2f1ed}@media print{table{font-size:9px}td,th{padding:3px}div{overflow:visible!important}}'
 if(mode==='html')return download('Hakeem-'+key+'.html','<!doctype html><meta charset="utf-8"><title>Hakeem '+key+'</title><style>'+style+'</style>'+body,'text/html')
 const win=window.open('','_blank')
 if(!win)throw Error('Allow pop-ups or download the HTML file to print.')
 win.document.write('<!doctype html><title>Hakeem '+key+'</title><style>'+style+'</style>'+body)
 win.document.close();win.focus();win.print()
}

async function signIn(values){
 const account=await api('POST',{login:true,...values,remember:values.remember==='on'})
 signedIn=account.signedIn
 displayName=account.displayName||'Owner'
 try{localStorage.removeItem('hk-signout')}catch{}
}
async function connectAgent(){
 const {challenge}=await api('POST',{startAgentBrowser:true})
 app.innerHTML='<section class="card"><h1>Hermes browser sign-in</h1><p>Use the paired Hakeem website_browser tool in this browser. Never enter a code supplied by another person.</p><code id="agentChallenge" style="overflow-wrap:anywhere">'+esc(challenge)+'</code><p><button class="main" id="openAgent">Open Hakeem</button></p><p role="status" id="agentStatus"></p></section>'
 $('#openAgent').onclick=()=>run(async()=>{
    const s=await api('POST',{restore:true})
    if(!s.signedIn){$('#agentStatus').textContent='Waiting for the paired Hermes agent.';return}
    signedIn=true
    displayName=s.displayName
    await load()
    render()
 })
}
async function resumeSession(){
 if(location.hash){login();return}
 app.innerHTML='<p role="status">Opening Hakeem…</p>'
 try{
   let pendingLogout=false
   try{pendingLogout=!agentBrowser&&!!localStorage.getItem('hk-signout')}catch{}
   if(pendingLogout){
     await api('POST',{logout:true})
     try{localStorage.removeItem('hk-signout')}catch{}
     login();return
   }
   const session=await api('POST',{restore:true})
   if(!session.signedIn){if(agentBrowser)return await connectAgent();login();return}
   displayName=session.displayName||'Owner'
   signedIn=true
   await load()
   render()
 }catch(e){
   signedIn=false
   if(e.status===401){login();return}
   app.innerHTML='<section class="card"><h1>Unable to reach Hakeem</h1><p>Check your connection and try again.</p>'+btn('retrySession','Try again','main')+'</section>'
 }
}
if (preview) {
    seed();
    render();
} else {
    window.addEventListener('storage',e=>{
        if(e.key==='hk-signout' && e.newValue && signedIn)location.reload()
    })
    window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
    run(resumeSession)
}

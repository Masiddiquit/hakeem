import {icons} from './icons.js';
import { local, nextDate, stamp, minute, fmt, empty, validate, closeDay, totals, search, csv, buckets, types, statuses } from './time.js';
const $ = s => document.querySelector(s), app = $('#app'), modal = $('#modal');
const preview = false;
const today = () => preview?'2026-12-21':local().slice(0,10);
let displayName=preview?'Demo':'Owner';
const initials=()=>displayName.split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase();
let date = today(), view = 'Today', token = '', records = new Map(), filter = {}, busy = false;
let theme='System';try{theme=localStorage.getItem('hk-theme')||'System'}catch{}
const sys = matchMedia('(prefers-color-scheme: dark)');
function appearance() { document.documentElement.dataset.theme = (theme === 'System' ? (sys.matches ? 'Dark' : 'Light') : theme).toLowerCase(); }
sys.onchange = appearance;
appearance();
const esc = x => String(x ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const pretty = d => new Date(d + 'T12:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const clock = s => s ? ((+s.slice(11, 13) % 12) || 12) + s.slice(13, 16) + (+s.slice(11, 13) < 12 ? ' AM' : ' PM') : 'Open';
const period = r => clock(r.start) + ' – ' + clock(r.end) + (r.end && r.start.slice(0, 10) !== r.end.slice(0, 10) ? ' (+1 day)' : '');
const colors = ['teal', 'purple', 'amber', 'red', 'slate'].map(x => 'var(--' + x + ')');
const btn = (action, name, cls = '') => '<button type="button" class="' + cls + '" data-act="' + esc(action) + '">' + name + '</button>';
const field = (name, label, value = '', type = 'text', extra = '') => '<label>' + label + '<input name="' + name + '" type="' + type + '" value="' + esc(value) + '" ' + extra + '></label>';
const select = (name, label, values, v) => '<label>' + label + '<select name="' + name + '">' + values.map(a => '<option value="' + esc(a) + '" ' + (v === a ? 'selected' : '') + '>' + esc(a || 'All types') + '</option>').join('') + '</select></label>';
const card = s => '<section class="card">' + s + '</section>';
const top = (a, b = '') => '<div class="flex"><h2>' + a + '</h2>' + b + '</div>';
const days = () => [...records.values()].filter(r => r.id !== 'tasks').map(r => r.body).sort((a, b) => b.date.localeCompare(a.date));
const day = () => records.get(date)?.body || empty(date);
const tasks = () => records.get('tasks')?.body || [];
const val = form => Object.fromEntries(new FormData(form));
const newId = () => crypto.randomUUID();
let timer;
function say(msg) { clearTimeout(timer); $('#toast').textContent = msg; timer = setTimeout(() => $('#toast').textContent = '', 5500); }
function openModal(name, s) {
    modal.className=''
    modal.innerHTML = top(name, btn('cancel', 'Close', 'link')) + s + '<p role="alert" class="bad" id="error"></p>';
    if (!modal.open)
        modal.showModal();
}
const problem = e => {
 if(!modal.open)return say(e.message)
 $('#error').textContent=e.message
 $('#error').scrollIntoView?.({block:'nearest'})
}
async function api(method, body, suffix = '') {
    const r = await fetch('/api/records' + suffix, { method, cache: 'no-store', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body && JSON.stringify(body) });
    const data = await r.json();
    if (!r.ok)
        throw Error(data.error || 'Unable to verify records.');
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
}
function login(){
 const params=new URLSearchParams(location.hash.slice(1))
 const activate=!preview&&['invite','recovery'].includes(params.get('type'))&&params.get('access_token')
 if(!preview&&location.hash)history.replaceState(null,'',location.pathname)
 if(activate)token=activate
 const form=activate?'<h1>Set your password</h1><p>Choose a unique password for your private Hakeem account.</p><form id="activate" class="stack">'+field('password','New password','','password','minlength="12" autocomplete="new-password" required')+field('confirm','Repeat password','','password','minlength="12" autocomplete="new-password" required')+'<button class="main">Save password</button></form>':'<h1>Welcome back</h1><p>Sign in to your private workspace.</p><form id="login" class="stack">'+field('email','Email','','email','autocomplete="username" required')+field('password','Password','','password','autocomplete="current-password" required')+'<button class="main">Sign in</button></form>'
 app.innerHTML='<div class="login"><div class="cover"><h1>Make every<br>hour yours.</h1><p>Keep a private timeline of work, travel and everything in between.</p></div><section>'+brand+form+'<small>Owner access only · No public registration</small></section></div>'
 if(params.get('error'))say('This invitation cannot be used. Request a new link.')
}
async function save(id, body) {
    const revision = records.get(id)?.revision || 0;
    const row = preview ? { id, body, revision: revision + 1 } : await api('POST', { id, body, revision });
    records.set(id, row);
    modal.close();
    render();
    say(preview ? 'Preview updated for this session.' : 'Saved.');
}
function row(r, withDay = false) {
    const dur = r.end ? fmt(minute(r.end) - minute(r.start)) : 'Open';
    const co = colors[[0, 1, 1, 2, 3][types.indexOf(r.type)]];
    return '<div class="row"><span class="dot" style="--co:' + co + '">' + icon(r.type) + '</span><div><strong>' + esc(r.name) + '</strong><small>' + (withDay ? pretty(r.start.slice(0, 10)) + ' · ' : '') + period(r) + ' · ' + esc(r.type) + '</small>' + (r.notes ? '<p class="notes">' + esc(r.notes) + '</p>' : '') + '</div><b>' + dur + '</b>' + btn('edit|' + (r.date || date) + '|' + r.id, 'Edit', 'link') + '</div>';
}
function resultRows() {
    const rows = search(days(), filter,nowMin());
    const details = [filter.q, filter.type, filter.from && 'From ' + filter.from, filter.to && 'Through ' + filter.to, filter.at, filter.until].filter(Boolean).map(esc).join(' · ');
    return card(top(rows.length + ' matching activities') + '<p>' + details + '</p>' + rows.map(x => row(x, true)).join('') + (rows.length ? '' : '<p>Try a wider date range or clear filters.</p>'));
}
function advanced() {
    const f = filter;
    const form = '<form id="find"><div class="grid filters">' + field('q', 'Activity or description', f.q, 'search') + select('type', 'Activity type', ['', ...types], f.type) + field('from', 'From date', f.from, 'date') + field('to', 'Through date', f.to, 'date') + field('at', 'At time or from', f.at, 'time') + field('until', 'Through time', f.until, 'time') + '</div><p>Use one time to see what was happening at that minute. Dates follow the calendar in Eastern time.</p><div class="actions"><button class="main">Search history</button>' + btn('range|30', 'Last 30 days') + btn('range|365', 'Last year') + btn('range|0', 'Clear') + '</div></form>';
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
    const rows = [['Wake date', 'Day status', 'Activity', 'Type', 'Start (Eastern)', 'End (Eastern)', 'Elapsed minutes', 'Notes'], ...found.map(r => [r.date, r.status, r.name, r.type, r.start, r.end, r.end ? minute(r.end) - minute(r.start) : '', r.notes])];
    if (!matches)
        rows.push([], ['Wake', 'Sleep', 'Awake minutes', ...buckets.map(s => s + ' minutes')], [d.wake, d.sleep, totals(d).awake, ...totals(d).values]);
    download('Hakeem-' + (matches ? 'history' : date) + '.csv', csv(rows), 'text/csv;charset=utf-8');
}
function connections() {
    return card(top('Connection status') + '<p>Only the tracker and tasks are enabled in this release.</p>' + [
        ['Hermes', 'Future voice and chat drafts will need approval before saving.'],
        ['Personal Gmail', 'Inbox summaries require read permission. Sending a recap is a separate permission.'],
        ['University email', 'Your school may require approval from its IT administrator.'],
        ['Calendar', 'Planned events and actual activity records stay separate.']
    ].map(([name, info]) => '<div class="row"><div><b>' + name + '</b><p>' + info + '</p></div><small>Not connected</small></div>').join(''));
}
// View templates. The preview and owner workspace use the same rendering paths.
const nav = [['Today','sun'],['Timeline','align-start-vertical'],['History','calendar-days'],['Tasks','list-checks'],['Assistant','sparkles'],['Inbox','mail'],['Memory','brain'],['Import data','download'],['Settings','settings-2']]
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
const sorted=d=>d.items.slice().sort((a,b)=>a.start.localeCompare(b.start))
const duration=(r,d)=>r.end?minute(r.end)-minute(r.start):d.date===today()?Math.max(0,nowMin()-minute(r.start)):0
function itemRow(r,d){
 const label=clock(r.start).replace(/ (AM|PM)$/,x=>r.end&&clock(r.end).endsWith(x)?'':x)+' – '+(r.end?clock(r.end):d.date===today()?'now':'open')
 return actionRow(r.name,label+'    /    '+r.type,fmt(duration(r,d)),catIcon(r),kindIndex(r),'edit|'+d.date+'|'+r.id)
}
function axes(d,awake){
 if(!d.wake||!awake)return ''
 return '<div class="axis">'+[0,1,2,3,4].map(i=>'<span>'+clock(stamp(minute(d.wake)+Math.round(awake*i/4)))+'</span>').join('')+'</div>'
}
function balance(d){
 const {runs,values,awake}=dayStats(d)
 const legend=buckets.map((k,i)=>'<div class="legend"><span>'+dot(i)+(i===1?'Personal & breaks':k)+'</span><b>'+fmt(values[i])+'</b></div>').join('')
 const bar='<div class="strip">'+runs.map(({a,b,k})=>`<span title="${buckets[k]} · ${fmt(b-a)}" style="flex:${b-a};background:${colors[k]}"></span>`).join('')+'</div>'
 let offset=0
 const arcs=values.map((v,i)=>{
  const amount=awake?v*100/awake:0
  const curve=amount?`<circle cx="82" cy="82" r="65" stroke="${colors[i]}" pathLength="100" stroke-dasharray="${Math.max(.1,amount-.68)} 100" stroke-dashoffset="-${offset+.34}"/>`:''
  offset+=amount;return curve
 }).join('')
 const ring=`<div class="ring"><svg viewBox="0 0 164 164" fill="none" stroke-width="16"><circle cx="82" cy="82" r="65" stroke="var(--weak)"/>${arcs}</svg><div><b>${fmt(awake)}</b><small>awake</small></div></div>`
 return {awake,bar,legend,ring}
}
function dashboard(d){
 const {awake,bar,legend,ring}=balance(d)
 const title=d.wake?clock(d.wake)+'   –   '+(d.sleep?clock(d.sleep):d.date===today()?clock(stamp(nowMin())):'open'):'Set your wake-up time'
 const end=big('bounds',!d.wake?'Start day':d.sleep?'Edit day':'End day',!d.wake?'sun':'moon')
 const total=fmt(awake)+(awake&&!(awake%60)?' 00m':'')
 const recent=sorted(d).reverse().slice(0,4).map(r=>itemRow(r,d)).join('')
 return `<section class="hero"><div><div class="cap">TIME AWAKE</div><b>${total}</b><span>${title}</span></div>${end}</section>
 <section class="card glance">${top('Day at a glance',btn('nav|Timeline','View timeline','link'))}${bar}${axes(d,awake)}</section>
 <div class="split"><section class="card recent">${top('Recent activities',btn('nav|Timeline','See all','link'))}${recent||emptyView('Start a new day','Choose your waking time to begin.', 'bounds')}</section>
 <section class="card timebalance"><h2>Time balance</h2><div class="mobile">${bar}</div>${ring}<div>${legend}</div></section>
 <div class="mobile shortcuts">${end}${btn('nav|Timeline','View full timeline','link')}</div></div>`
}
const emptyView=(title,msg,act)=>`<div class="empty">${mark('sunrise')}<h3>${esc(title)}</h3><p>${esc(msg)}</p>${act?btn(act,'Get started','link'):''}</div>`
function timeline(d){
 if(!d.wake)return card(emptyView('Your timeline is ready','Set wake-up time to begin this day.','bounds'))
 const {awake,runs,values}=dayStats(d),begin=minute(d.wake),scale=Math.max(awake,1)
 const rows=sorted(d).map(r=>({...r,k:kindIndex(r),a:minute(r.start),minutes:duration(r,d)}))
 for(const {a,b,k} of runs.filter(r=>r.k===4))rows.push({name:'Unlogged time',start:stamp(a),end:stamp(b),k,a,minutes:b-a})
 const ticks='<i></i>'.repeat(5)
 const axis='<div class="ticks">'+ticks+'</div>'
 const table=rows.sort((a,b)=>a.a-b.a).map(r=>{
   const desc=r.name+' · '+period(r)+' · '+(r.type||'Buffer')+(r.notes?' · '+r.notes:'')
   return `<button type="button" class="track" data-act="${r.id?'edit|'+date+'|'+esc(r.id):'gap|'+r.a+'|'+r.minutes}" title="${esc(desc)}"><time>${clock(r.start)}</time><strong>${dot(r.k)}<span>${esc(r.name)}</span></strong><span class="rail">${axis}<span class="block" style="--co:${colors[r.k]};left:${100*(r.a-begin)/scale}%;width:${100*r.minutes/scale}%"></span></span><b>${r.end?fmt(r.minutes):fmt(r.minutes)+' •'}</b></button>`
 }).join('')
 const trip=rows.filter(r=>r.k===2).reduce((s,r)=>s+r.minutes,0)
 const hint=isDemoDate()&&trip===120&&values[2]===90&&rows.some(r=>r.name==='Supplier call')?'The trip lasted 2 hours. The supplier call counts as work, so only 1h 30m of travel fills the day.':trip>values[2]?'Travel overlaps other activities. Only '+fmt(values[2])+' is added to the daily balance.':'Select an activity to inspect or edit it. Select an unlogged interval to fill the gap.'
 return `<section class="card schedule"><div class="track titles"><span>START</span><span>ACTIVITY</span><div class="rail">${axes(d,awake)}</div><span>DURATION</span></div>${table||emptyView('No intervals yet','Log an activity to see its duration.','add')}</section>${note(hint)}<div class="tools no-print">${btn('bounds','Wake, sleep & work status','link')}${btn('nav|Reports','Download report','link')}</div>`
}
function week(){
 const dates=Array.from({length:7},(_,i)=>nextDate(date,i-6))
 const cols=dates.map(s=>{
  const d=records.get(s)?.body||empty(s)
  const {awake,values}=dayStats(d)
  const bars=values.map((v,i)=>v?`<i style="height:${v/15}%;background:${colors[i]}" title="${buckets[i]} · ${fmt(v)}"></i>`:'').join('')
  return `<button class="column" data-act="day|${s}"><span class="stackbar"><b>${awake?fmt(awake):'–'}</b>${bars}</span><small>${pretty(s).slice(0,3)+' '+Number(s.slice(8))}</small></button>`
 }).join('')
 return `<section class="card week">${top(dateLabel(dates[0],false).split(', ')[1]+' – '+(dates[0].slice(5,7)===date.slice(5,7)?Number(date.slice(8)):dateLabel(date,false).split(', ')[1]),btn('choose','Time awake','link'))}<div class="columns">${cols}</div></section>`
}
function historyView(){
 const recent=days().filter(d=>d.date<=date).slice(0,3).map(d=>[dateLabel(d.date,false),d.status+(d.status==='Working'?' day':'')+'    /    '+clock(d.wake)+' – '+clock(d.sleep),fmt(dayStats(d).awake),d.status==='Day off'?'sun':'calendar',d.status==='Day off'?1:0,'day|'+d.date])
 const searchPanel=card('<h2>Find an activity</h2><form class="stack" id="quick">'+field('q','Search names and notes',filter.q||'','search')+select('type','Include',['',...types],filter.type)+submit(ic('search',18)+' Show matches')+btn('nav|Search','Search by date & time','link')+'</form>')
 return week()+'<div class="split hist">'+group('Recent days',recent)+searchPanel+'</div>'
}
function report(){
 const d=day(),{bar,awake}=balance(d)
 const values=dayStats(d).values
 const lines=sorted(d).map(r=>`<div class="emailrow"><span>${clock(r.start)}</span><strong>${dot(kindIndex(r))}${esc(r.name)}</strong><span>${esc(r.type)}</span><b>${fmt(duration(r,d))}</b></div>`).join('')
 const tomorrow=tasks().filter(t=>!t.done&&t.due===nextDate(date)).map(t=>esc(t.name)).join(' · ')
 return `<div class="recap"><div class="no-print"><h1>Your evening<br>recap</h1><p>${preview?'Design sample. No email will be sent.':'Review your waking day and download a copy. Email is not connected.'}</p>${reportButtons(false)}${btn('choose','Change day','link')}</div><section class="card email"><div class="flex">${brand}<small>${dateLabel(date).toUpperCase()}</small></div><div class="emailhero"><h2>Your day in review</h2>${d.wake?clock(d.wake)+' to '+clock(d.sleep)+'   •   '+fmt(awake)+' awake':'No time recorded'}</div>${bar}<div class="emailvals">${values.map((v,i)=>'<div>'+dot(i)+buckets[i]+'<b>'+fmt(v)+'</b></div>').join('')}</div><h2>Your timeline</h2>${lines}<h3>Tomorrow</h3><p>${tomorrow||'No planned tasks'}</p>${btn('nav|Timeline','Open my day in Hakeem','link')}</section></div>`
}
function tasksPage(){
 const list=tasks().map(r=>[r.name,r.done?'Completed':r.due?pretty(r.due):'No due date',r.done?'Done':r.due===nextDate(date)?'Tomorrow':'Open',r.done?'circle-check':/call/i.test(r.name)?'phone':/assign/i.test(r.name)?'graduation-cap':'package',r.done?-1:0,'taskDetail|'+r.id])
 return divider(list.length?group('Upcoming',list):card(emptyView('No tasks yet','Add a task with an optional due date.','newTask')),group('Personal tools',[
 ['Calendar','Meetings and classes','Setup','calendar',1,'connections'],['Expenses','Find receipts in your notes','Search','wallet',2,'nav|Search'],['Routines','Prayer, health and exercise','Open','heart',3,'nav|Timeline'],['Notes & documents','Study, research and shopping lists','Search','files',0,'nav|Search']]))+note('Adding a due date leaves the activity timeline unchanged. Start an entry when you begin.')
}
function settings(){
 const pictures=['System','Light','Dark'].map(x=>`<button data-act="theme|${x}" class="skin ${theme===x?'chosen':''}"><i class="${x}"></i><span>${x}${ic(theme===x?'circle-check':'circle')}</span></button>`).join('')
 return card('<h2>Appearance</h2><div class="skins">'+pictures+'</div>')+divider(group('Connections',[
 ['Personal Gmail','Daily recap and inbox','Details','mail',0,'connections'],['University email','School authorization required','Details','graduation-cap',1,'connections'],['Hermes on Dell','Manage devices and sign-ins','Details','monitor',2,'connections'],['Email design','Once per approved bedtime','Preview','moon',0,'nav|Reports']]),group('Your data',[
 ['Private profile','Only you can view your timeline','Account','user',0,'profile'],['Memory & history','View personal preferences','Manage','brain',1,'nav|Memory'],['Data portability','Download a personal backup','Export','download',2,'backup'],[preview?'Reset preview':'Sign out',preview?'Clear the temporary workspace':'Close this session',preview?'Reset':'Sign out','log-out',3,preview?'reset':'logout']]))
}
function assistant(){
 return divider(group('Recent conversations',preview?[
 ['Record my morning','Telegram   /   3 draft activities','Review','mic',-1,'batch'],['When did I leave the warehouse?','Desktop   /   Matched one activity','4:15 PM','monitor',0,'nav|Timeline'],['Move my study session','WhatsApp   /   Pending review','Review','history',1,'edit|2026-12-21|demo-9'],['Summarize my day','iPhone   /   Review open activities','Open','moon',2,'bounds']]:[['No conversations yet','Hermes is not connected.','Details','mic',-1,'connections']]),group('Ways to connect',[
 ['Hermes Mobile','Private connection to the Dell','Setup','smartphone',-1,'connections'],['Desktop & terminal','One local agent','Setup','monitor',-1,'connections'],['Telegram','Personal chat only','Setup','send',-1,'connections'],['WhatsApp','Dedicated number','Setup','message-circle',-1,'connections']]))+note(preview?'Sample conversations show the review process. No messages are sent.':'Connect Hermes before using voice or chat. Activity entry is available now.')
}
function inbox(){
 return divider(group('Recent threads',preview?[
 ['Updated course schedule','University   /   4 messages','Action needed','graduation-cap',1],['Delivery window confirmed','Personal Gmail   /   3 messages','Tomorrow','truck',0],['Gym membership receipt','Personal Gmail   /   1 message','Receipt','receipt',2],['Library hours for winter break','University   /   2 messages','Read later','book-open',1]]:[['No accounts linked','Email sync is not active.','Setup','mail',-1,'connections']]),
 group(preview?'Updated course schedule':'Mail accounts',preview?[
 ['What changed','Tuesday’s class moved to 6 PM.','','calendar',1],['Next action','Confirm that you can attend.','','list-checks',0],['Suggested reply','Thank you. I can attend at 6 PM.','','pencil',-1],['Review reply','Check recipient and full message.','Draft','send',-1]]:[['Personal Gmail','No permission granted','','mail',0],['University email','No permission granted','','graduation-cap',1]]))+note('Messages stay in the original mailbox. No email accounts are connected.')
}
function memory(){
 return divider(group('Saved preferences',[
 ['English text replies','Preference   /   All channels','','languages',0],['Eastern time','Time zone   /   New York','','clock',2],['Review before saving','Rule   /   All activities','','list-checks',1],['Keep overlapping activities','Rule   /   Time tracking','','layers',-1]]),
 group('Search conversations',[
 ['Activity history','Search saved names and descriptions','Search','search',-1,'nav|Search'],...(preview?[['Supplier call','Dec 21    /    Telegram','Sample','phone',0],['Study session','Dec 20    /    iPhone','Sample','book-open',1]]:[]),['Manage history','Download your tracker data','Export','archive',-1,'backup']]))+note('These tracking rules are separate from Hermes memory. Chat history is not connected.')
}
function imports(){
 return divider(group('Check your records',preview?[
 ['Morning routine','Personal   /   Dec 20   /   7:00 – 8:30 AM','Ready','check',-1],['Visit family','Travel   /   Found an identical entry','Skip duplicate','copy',4],['Late shift break','Personal   /   Confirm the date after midnight','Review','moon',2],['Packing orders','Work   /   Missing an end time','Review','clock',2],['Other users’ records','Team rows are excluded.','Excluded','shield',4]]:[['No file selected','Hakeem JSON backup   /   One day at a time','Choose file','upload',0,'upload']]),
 card('<h2>Import summary</h2><p>Review a Hakeem backup and add a missing day. Existing days are never replaced.</p>'+big('upload','Choose JSON backup','upload')+'<input hidden type="file" accept=".json" id="file"><p>Hourline imports are still in planning. There is no connection to your company account.</p>'))+note('No missing time is guessed. Check the preview before you save anything.')
}
const views={Today:dashboard,Timeline:timeline,History:historyView,Tasks:tasksPage,Assistant:assistant,Inbox:inbox,Memory:memory,'Import data':imports,Settings:settings,Reports:report,Search:advanced}
function render(){
 const d=day(),dayname=dateLabel(date,false)
 const liveHeading=+local().slice(11,13)
 const greet=preview?'evening':liveHeading<12?'morning':liveHeading<18?'afternoon':'evening'
 const titles={
 Today:['Good '+greet+', '+who(),dateLabel(date)+'    /    New York'],
 Timeline:['Timeline',dayname+'    /    '+d.status+(d.status==='Working'?' day':'')+'    /    Eastern time','Log activity'],
 History:['History','Browse your waking days, including overnight entries.','Import history','nav|Import data','download'],
 Search:['Search history','Find an activity by date, time or description.','View history','nav|History','history'],
 Reports:['Daily report',dateLabel(date),'View timeline','nav|Timeline','align-start-vertical'],
 Tasks:['Tasks & follow-ups','Plans stay separate from time you have already spent.','Add task','newTask'],
 Assistant:['Ask your assistant','One assistant across five channels    /    Replies in English text',preview?'Review drafts':'Connections',preview?'batch':'connections','list-checks'],
 Inbox:['Inbox','Personal Gmail and university account','Account settings','nav|Settings','settings-2'],
 Memory:['Memory & history','Manage what the assistant remembers and search past conversations.','Privacy settings','nav|Settings','shield-check'],
 'Import data':['Bring your history','Import your own records    /    Review before saving','Choose file','upload','upload'],
 Settings:['Settings','Appearance, accounts and privacy','See mobile views','mobile','smartphone']
 }
 const [title,subtitle,call='Add activity',target='add',glyph='plus']=titles[view]
 const menu=nav.map(([name,im],i)=>{
  const label=({0:'MY DAY',4:'PERSONAL',7:'ACCOUNT'})[i]
  const counter=name==='Tasks'?'<b>'+tasks().filter(t=>!t.done).length+'</b>':''
  return (label?'<div class="cap">'+label+'</div>':'')+btn('nav|'+name,ic(im,21)+name+counter,(view===name||view==='Search'&&name==='History')?'active':'')
 }).join('')
 const controls=ib('nav|Search','search','Search history')+ib('theme|'+(dark()?'Light':'Dark'),dark()?'sun':'moon','Change appearance')+ib('nav|Tasks','bell','Tasks')+big(target,call,glyph)
 const profile='<button data-act="profile" class="profile"><i>'+esc(initials())+'</i><span>'+who()+'<small>Personal space</small></span></button>'
 const displayDate=view==='Today'?dayname+'<span class="extraDate">, '+date.slice(0,4)+'    /    New York</span>':subtitle
 const dateControl=['Today','Timeline','History','Reports'].includes(view)?btn('choose',displayDate,'subtitle'):'<span class="subtitle">'+subtitle+'</span>'
 const small=btn('menu',brand,'flat')+ib('theme|'+(dark()?'Light':'Dark'),dark()?'sun':'moon','Change theme')+ib('nav|Tasks','bell','Upcoming tasks')
 const mobileNav=[['nav|Today','sun','Today'],['nav|History','calendar','History'],['add','plus','Add activity'],['nav|Assistant','sparkles','Assistant'],['menu','settings-2','All sections']].map(r=>ib(...r)).join('')
 app.innerHTML=`<aside>${brand}<nav>${menu}</nav><footer>${btn('mobile',ic('smartphone')+'iPhone views','flat')}${profile}</footer></aside>
 <main class="page-${view.split(' ')[0]}"><div class="mobile mast">${small}</div><header><div><h1>${title}</h1>${dateControl}</div><div class="toolbar">${controls}</div></header>
 ${views[view](d)}<div class="mobile bottom">${mobileNav}</div></main>
 ${preview?'<div class="proof"><b>HAKEEM　 /　 DESIGN REVIEW　 •　 SAMPLE DATA</b><span>Changes last until reload</span>'+btn('nav|Timeline','Timeline','link')+btn('nav|Reports','Reports','link')+'</div>':''}`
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
function activity(r) {
 const d=day()
 if(!d.wake){bounds();return}
 const start=r?.start||(d.sleep||date!==today()||preview?d.wake:local())
 const category=r?.category||(/study/i.test(r?.name||'')?'Education':'')
 const fields='<h2>Activity details</h2><form id="activity" class="stack">'+
 field('name','Name',r?.name,'text','required maxlength="160"')+
 '<div class="grid">'+select('type','Type',types,r?.type||'Work')+
 field('category','Category',category,'text','maxlength="80" placeholder="Optional"')+'</div>'+
 '<div class="grid dates">'+field('start','Start',start,'datetime-local','required')+field('end','End',r?.end,'datetime-local')+'</div>'+
 '<div>'+select('state','Status',['Completed','In progress'],r?.end?'Completed':'In progress')+'</div>'+
 '<label>Description<textarea name="notes" maxlength="3000" rows="3">'+esc(r?.notes)+'</textarea></label>'+
 '<input type="hidden" name="id" value="'+esc(r?.id||newId())+'"><div class="flex">'+
 (r?btn('delete|'+r.id,'Delete activity…','link bad'):btn('cancel','Cancel','link'))+
 submit(ic('eye',17)+(r?'　 Preview correction':'　 Review activity'))+'</div></form>'
 const side='<h2>'+(r?'Review correction':'Before you save')+'</h2><p>Check the times and duration. Activities that overlap will stay on the timeline.</p><div id="metrics"></div><button class="main" form="activity">'+(r?'Review changes':'Preview activity')+'</button>'
 workScreen(r?'Edit activity':'New activity',dateLabel(date,false)+'    /    Eastern time',fields,side,'If another device edits this','Saving stops if a newer version exists. Copy your changes before reloading the day.')
 const form=$('#activity'),f=form.elements
 function update(){
   let length='Open',delta='–'
   try{
    if(f.end.value){
      const minutes=minute(f.end.value)-minute(f.start.value)
      if(minutes<=0)throw Error()
      length=fmt(minutes)
      const diff=minutes-(r?duration(r,d):0)
      delta=(diff>0?'+':diff<0?'−':'')+fmt(Math.abs(diff))
    }
   }catch{length='Check times'}
   $('#metrics').innerHTML=metric('Previously ended',r?clock(r.end):'–')+metric('New end',clock(f.end.value))+metric('Duration',length)+metric('Change',delta)
 }
 form.oninput=e=>{
   if(e.target===f.end)f.state.value=f.end.value?'Completed':'In progress'
   if(e.target===f.state){
    if(f.state.value==='In progress')f.end.value=''
    else if(!f.end.value&&f.start.value)f.end.value=stamp(minute(f.start.value)+30)
   }
   update()
 }
 update()
 f.name.focus({preventScroll:true})
}
function bounds() {
    const d = day();
    if(isDemoDate()&&!d.sleep&&view==='Today'){reviewDay({...d,sleep:'2026-12-21T22:30'});return}
    editBounds()
}
function editBounds(){
    const d=day();
    openModal('Waking day', '<p>Choose the actual sleep date, even if it falls after midnight. Leave it blank to keep the day open.</p><form id="bounds" class="stack">' + select('status', 'Work status', statuses, d.status) + field('wake', 'Wake-up', d.wake || date + 'T' + (date === today() ? local().slice(11) : '07:00'), 'datetime-local', 'required') + field('sleep', 'Bedtime', d.sleep || (isDemoDate()?'2026-12-21T22:30':''), 'datetime-local') + '<div class="actions">' + btn('now', 'Use current bedtime') + submit('Review day') + '</div></form>');
}
function reviewDay(d) {
    if (!d.sleep) {
        validate(d);
        review('Review day', d, d.status + ' · Wake at ' + d.wake.replace('T', ' ') + (day().sleep ? '\nPreviously completed activities will stay closed.' : ''));
        return;
    }
    const open = d.items.filter(r => !r.end);
    const updated = closeDay(d, d.sleep);
    pending = { id: date, body: updated };
    const ready=totals(updated)
    const controls='<h2>From wake-up to bedtime</h2><div class="grid"><div><p>Wake · '+pretty(date)+'</p><b>'+clock(d.wake)+'</b></div><div><p>Sleep · '+pretty(d.sleep.slice(0,10))+'</p><b>'+clock(d.sleep)+'</b></div></div>'+
      '<form id="close"><h3>Finish open activities</h3>'+ (open.map(r=>'<div class="endrow">'+mark(catIcon(r),kindIndex(r))+field(r.id,esc(r.name)+' · from '+clock(r.start),d.sleep,'datetime-local','required')+'</div>').join('')||'<p>All activities have an end time.</p>')+
      '<h3>Gaps to review</h3><div id="gaps"></div>'+btn('editBounds','Edit wake-up or bedtime','link')+'</form>'+
      '<div class="inset"><b>'+ic('mail')+'　Daily recap</b><p>Open your report after saving to download it. Email delivery is not connected.</p></div>'
    const side='<h2>Ready to close?</h2><p>Approval will finish the open activities at the times you choose and save bedtime. Remaining gaps count as buffer.</p><div id="metrics"></div><button class="main" form="close">'+ic('check',18)+'　 Approve & close day</button>'
    workScreen('Close your day',dateLabel(date,false)+'    /    Review before saving',controls,side,'Going to bed past midnight?','The report belongs to the day you woke up. Choose tomorrow’s date for a bedtime after midnight.')
    const sync=()=>{
      const edits=val($('#close'))
      try{
       const current=validate({...updated,items:updated.items.map(r=>Object.hasOwn(edits,r.id)?{...r,end:edits[r.id]}:r)})
       const {values,runs}=totals(current)
       $('#metrics').innerHTML=metric('Time awake',fmt(ready.awake))+metric('Open activities',open.length)+metric('Unlogged time',fmt(values[4]))+metric('Report date',pretty(date))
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
 date=today()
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
 $('#metrics').innerHTML=metric('Date',pretty(date))+metric('Selected',chosen.length+' of '+voiceDrafts.length)+metric('Work',fmt(values[0]))+metric('Travel only',fmt(values[2]))
 const button=modal.querySelector('[data-act="applyDrafts"]')
 button.disabled=!chosen.length
 button.textContent='Approve '+chosen.length+(chosen.length===1?' activity':' activities')
}

async function action(value) {
    const [k, a, id] = value.split('|');
    switch (k) {
        case 'menu':if(document.body.classList.contains('phoneMode')){document.body.classList.remove('phoneMode');render();break}openModal('Hakeem','<nav>'+nav.map(([s,im])=>btn('nav|'+s,ic(im)+s)).join('')+btn('nav|Reports','Reports')+btn('nav|Search','Search')+btn('profile','Profile')+'</nav>');break;
        case 'mobile':document.body.classList.toggle('phoneMode');modal.close();render();break;
        case 'day':date=a;view='Timeline';modal.close();render();break;
        case 'reset':location.reload();break;
        case 'connections':openModal('Connections',connections());break;
        case 'upload':if(!$('#file')){view='Import data';render()}$('#file').click();break;
        case 'profile':openModal('Personal space','<p>'+who()+' · Eastern time</p><div class="actions">'+btn('nav|Reports','Reports')+btn('nav|Settings','Settings')+(preview?btn('reset','Reset preview'):btn('logout','Sign out'))+'</div>');break;
        case 'gap':activity();$('#activity [name=start]').value=stamp(+a);$('#activity [name=end]').value=stamp(+a+Number(id));break;
        case 'taskDetail':{
          const t=tasks().find(x=>x.id===a)
          openModal('Review task','<p>'+esc(t.name)+'</p><div class="actions">'+btn('toggle|'+t.id,t.done?'Reopen':'Complete','main')+btn('removeTask|'+t.id,'Remove','bad')+'</div>');break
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
            view = a;
            if (a === 'Today')
                date = today();
            render();
            break;
        case 'cancel':
            modal.close();
            break;
        case 'add':
            activity();
            break;
        case 'editBounds':editBounds();break;
        case 'bounds':
            bounds();
            break;
        case 'now':
            modal.querySelector('[name=sleep]').value = local();
            break;
        case 'choose':
            openModal('Open a waking day', '<form id="choose" class="stack">' + field('date', 'Date', date, 'date', 'required') + submit('Open day') + '</form>');
            break;
        case 'edit':
            date = a;
            activity(day().items.find(x => x.id === id));
            break;
        case 'delete':
            review('Confirm deletion', { ...day(), items: day().items.filter(r => r.id !== a) }, 'Remove ' + day().items.find(r => r.id === a).name + ' from ' + date + '? This removes the entry from your timeline.');
            break;
        case 'confirm':
            await save(pending.id, pending.body);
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
            const style = 'body{font:16px/1.5 system-ui;color:#123839;margin:30px auto;padding:0 16px;max-width:800px}h1,h2{color:#086b5c}.flex,.row{display:flex;align-items:center;justify-content:space-between;gap:1em;border-bottom:1px solid #dce6e4;padding:9px 0}.row div{flex:1;overflow-wrap:anywhere}small{display:block;color:#516968}.dot{display:none}';
            const reportHTML = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hakeem report</title><style>' + style + '</style><body><b>HAKEEM</b>' + article.outerHTML + '</body></html>';
            download('Hakeem-' + (view === 'History' ? 'history' : date) + '.html', reportHTML, 'text/html');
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
        case 'newTask':
            openModal('Personal task', '<form id="task" class="stack">' + field('name', 'Name', '', 'text', 'required maxlength="200"') + field('due', 'Due date', '', 'date') + submit('Review') + '</form>');
            break;
        case 'toggle':
        case 'removeTask': {
            const row = tasks().find(r => r.id === a);
            review('Review task', k === 'toggle' ? tasks().map(r => r === row ? { ...row, done: !row.done } : r) : tasks().filter(r => r !== row), (k === 'removeTask' ? 'Remove ' : row.done ? 'Reopen ' : 'Complete ') + row.name + '?', 'tasks');
            break;
        }
        case 'reload':
            await load();
            render();
            break;
        case 'logout': {modal.close();
            const done = api('POST', { logout: true });
            token = '';
            records.clear();
            pending = null;
            filter = {};
            modal.innerHTML = '';
            login();
            await done;
            break;
        }
    }
}
async function submitForm(form) {
    const values = val(form);
    switch (form.id) {
        case 'activate':{
            if(values.password!==values.confirm)throw Error('The passwords must match.')
            await api('POST',{activate:true,password:values.password})
            token='';login();say('Password saved. Sign in with your email.');break
        }
        case 'login':
            const account=await api('POST', { login: true, ...values })
            token=account.token;displayName=account.displayName||'Owner'
            await load();
            render();
            break;
        case 'choose':
            date = values.date;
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
            if(!values.end&&values.state==='Completed')throw Error('Choose an end time or mark this activity in progress.')
            delete values.state
            const d = day();
            const changes = validate({ ...d, items: [...d.items.filter(r => r.id !== values.id), values] });
            const old = d.items.find(x => x.id === values.id);
            const summary = r => [r.name + ' · ' + r.type, r.start.replace('T', ' ') + ' to ' + (r.end?.replace('T', ' ') || 'open'), r.notes].join('\n');
            review(old ? 'Review correction' : 'Review activity', changes, (old ? 'Previous\n' + summary(old) + '\nProposed\n' : '') + summary(values));
            break;
        }
        case 'bounds':
            reviewDay({ ...day(), ...values });
            break;
        case 'close': {
            const d = pending.body;
            await save(date, validate({ ...d, items: d.items.map(r => Object.hasOwn(values, r.id) ? { ...r, end: values[r.id] } : r) }));
            break;
        }
        case 'task':
            if (!values.name.trim())
                throw Error('Enter a task name.');
            review('Review task', [...tasks(), { ...values, done: false, id: newId() }], values.name + ' · ' + (values.due || 'No deadline'), 'tasks');
            break;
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
   const backup=JSON.parse(await file.text())
   if(!Array.isArray(backup))throw Error('Choose a Hakeem JSON backup.')
   const available=backup.filter(r=>r.id!=='tasks'&&!records.has(r.id)&&r.body?.date===r.id).map(r=>validate(r.body))
   if(!available.length)throw Error('No missing days found. Existing records are unchanged.')
   openModal('Choose a missing day',available.map((d,i)=>btn('restore|'+i,esc(d.date)+' · '+d.items.length+' entries')).join(' '))
   modal.querySelectorAll('[data-act^="restore"]').forEach((el,i)=>{el.onclick=ev=>{
     ev.stopPropagation()
     const d=available[i]
     review('Restore '+d.date+'?',d,d.items.map(r=>r.name+' · '+period(r)).join('\n'),d.date)
   }})
 }catch(error){problem(error)}
 e.target.value=''
})
document.addEventListener('submit', e => { e.preventDefault(); run(() => submitForm(e.target)); });
document.addEventListener('click', e => {
    const button = e.target.closest('button[data-act]');
    if (button)
        run(() => action(button.dataset.act));
});
if (preview) {
    seed();
    render();
}
else
    login();

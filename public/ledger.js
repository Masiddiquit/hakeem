import { totals, nextDate, stateOf, elapsed, away, minute, types, activityStates, statuses, usableId } from './time.js';

export const pad = n => String(n).padStart(2,'0');
export function shiftMonth(date,delta) {
    const dt=new Date(date.slice(0,7)+'-01T12:00Z');
    dt.setUTCMonth(dt.getUTCMonth()+delta);
    const last=new Date(Date.UTC(dt.getUTCFullYear(),dt.getUTCMonth()+1,0)).getUTCDate();
    return dt.toISOString().slice(0,8)+pad(Math.min(+date.slice(8),last));
}
export function statusRange(from,to,status,lookup) {
    if (!statuses.includes(status)) throw Error('Choose a day status.');
    minute(from+'T12:00'); minute(to+'T12:00');
    if (from>to) [from,to]=[to,from];
    const rows=[];
    for(let id=from;id<=to;id=nextDate(id)){
        if(rows.length>=62)throw Error('Choose up to 62 dates at a time.');
        rows.push({...lookup(id),status});
    }
    return rows;
}
export const weekday = d => (new Date(d+'T12:00Z').getUTCDay()+6)%7;
export function datesIn(key){
    const result=[];
    for(let d=key+(key.length===4?'-01-01':'-01');d.startsWith(key);d=nextDate(d))result.push(d);
    return result;
}
export function windows(dates,annual) {
    const result=[];
    for(const d of dates){
        if (!result.length || (annual ? d.endsWith('-01') : weekday(d)===0)) result.push([]);
        result.at(-1).push(d);
    }
    return result;
}
export const countTitles=['Done','Open','Pending','Cancelled','Away days','Work entries','Personal & breaks entries'];
export const hourTitles=['Productive','Personal & breaks','Time travelled','Delivery','Buffer','Awake'];
// Status detail is the union of matching work spans, never extra time in a day.
function statusMinutes(d,status,now){
    if(!d.wake || away(d))return 0;
    const spans=d.items.filter(r=>r.start && r.type==='Work' && stateOf(r)===status)
        .map(r=>[minute(r.start),elapsed(r,d,now)]).sort((a,b)=>a[0]-b[0]);
    let end=0, total=0;
    for(const [a,m] of spans){
        total+=Math.max(0,a+m-Math.max(a,end));
        end=Math.max(end,a+m);
    }
    return total;
}
export function summarize(d,now){
    const {values,awake,runs}=totals(d,now);
    const hours=[...values,awake],counts=[0,0,0,0,Number(away(d)),0,0],paint=[0,0,0,0,0,0];
    for(const r of d.items){
        const state=stateOf(r);
        counts[{'Completed':0,'In Progress':1,'On Hold':1,'Pending':2,'Cancelled':3}[state]]++;
        if(r.type==='Work')counts[5]++;
        if(['Personal','Break'].includes(r.type))counts[6]++;
    }
    for(const {a,b,k} of runs)paint[k]+=b-a;
    return {hours,counts,paint,detail:['Pending','Cancelled'].map(s=>statusMinutes(d,s,now))};
}
export function combine(entries){
    const sums={};
    for(const key of ['hours','counts','paint','detail'])
        sums[key]=entries[0][key].map((_,i)=>entries.reduce((n,x)=>n+x[key][i],0));
    return sums;
}
export const defaults={Operations:'Work',Admin:'Work',Marketing:'Work',Personal:'Personal',Break:'Break',Travel:'Travel',Delivery:'Delivery'};
export function checkLists(lists) {
    if(!Array.isArray(lists))throw Error('Check saved lists.');
    const ids=new Set(),names=new Set();
    for(const item of lists) {
        const {kind,id,label,base}=item;
        const builtins=kind==='category'?Object.keys(defaults):kind==='status'?activityStates:types;
        if(!['category','type','status'].includes(kind) || !usableId(id) || ids.has(id) || typeof label!=='string' || !label.trim() || label.length>80 ||
           !(kind==='status'?['Pending','Completed','Cancelled']:types).includes(base)) throw Error('Check the name and how this item counts.');
        const key=kind+'|'+label.trim().toLowerCase();
        if(names.has(key)||builtins.some(x=>x.toLowerCase()===label.trim().toLowerCase())) throw Error('That name is already in use.');
        names.add(key); ids.add(id);
    }
    return lists;
}
// A deleted label falls back by ID, so reusing its name cannot reassign history.
export function resolveDay(d,lists){
    return {...d,items:d.items.map(r=>{
        const out={...r};
        delete out.statusLabel;delete out.typeLabel;
        if(r.categoryId)out.category=lists.find(x=>x.kind==='category'&&x.id===r.categoryId)?.label||'Operations';
        if(r.statusId){
            const s=lists.find(x=>x.kind==='status'&&x.id===r.statusId);
            out.state=s?.base||'Pending';
            if(s)out.statusLabel=s.label;
        }
        if(r.typeId)out.typeLabel=lists.find(x=>x.kind==='type'&&x.id===r.typeId)?.label;
        return out;
    })};
}

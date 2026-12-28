import test from 'node:test';
import assert from 'node:assert/strict';
import { totals,validate,empty,minute,closeDay,overnight,search } from '../public/time.js';
import { windows,datesIn,shiftMonth,summarize,combine,statusRange,resolveDay,checkLists } from '../public/ledger.js';
import { checkRecord } from '../api/records.js';
const date='2026-12-21',t=h=>date+'T'+h;
function item(type,a,b,state='Completed',id=type){
    return {id,name:type,notes:'',type,start:t(a),end:b?overnight(t(a),t(b)):'',state};
}
const make=items=>({...empty(date),wake:t('05:00'),sleep:'2026-12-22T00:00',items});
const now=minute('2026-12-22T01:00');
test('Two full trips and work during travel survive midnight',()=>{
    const d=make([item('Travel','05:00','12:00'),item('Travel','18:00','00:00','Completed','second'),
      item('Work','10:00','11:00'),item('Personal','13:00','13:30'),item('Work','14:00','16:00','Completed','second-work')]);
    assert.deepEqual(summarize(validate(d),now).hours,[180,30,780,0,210,1140]);
});
test('Sleeping ends open timers once. Missing wake allows capture without totals.',()=>{
    const d=validate({...empty(date),items:[item('Travel','21:00','','In Progress'),item('Work','22:00','','Pending')]});
    assert.deepEqual(totals(d,now).values,[0,0,0,0,0]);
    d.wake=t('21:00');
    assert.deepEqual(totals(d,now).values,[0,0,240,0,0]);
    assert.equal(search([d],{at:'00:30',from:'2026-12-22'},now).length,1);
    const closed=closeDay(d,'2026-12-22T01:00');
    assert.deepEqual(closed.items.map(x=>x.state),['Completed','Pending']);
    assert.equal(totals({...closed,sleep:''},now+15).values[2],240);
    assert.equal(totals(d,now+1440).values[2],1680);
});
test('Day off and vacation preserve travel, personal time and delivery. Work-only stays logged.',()=>{
    const d=make([item('Delivery','05:00','05:20'),item('Work','05:10','06:00'),item('Travel','06:00','14:00'),item('Break','09:00','10:00')]);
    for(const status of ['Day off','Vacation']){
        const r=summarize({...d,status},now);
        assert.deepEqual(r.hours,[0,60,480,20,600,1140]);
        assert.equal(r.paint[5],40);
        assert.equal(r.counts[4],1);
        assert.equal(r.paint.reduce((a,b)=>a+b),1140);
    }
    assert.equal(summarize({...d,status:'Half day'},now).hours[0],50);
});
test('Status detail never inflates productive hours or painted time',()=>{
    const d=make([item('Work','10:00','14:00'),item('Work','11:00','12:00','Pending','a'),
      item('Work','11:30','12:30','Pending','b'),item('Work','10:00','12:00','Cancelled','c'),
      item('Break','13:00','13:30','On Hold')]);
    const x=summarize(validate(d),now);
    assert.deepEqual(x.detail,[90,120]);assert.equal(x.hours[0],210);
    assert.deepEqual(x.counts,[1,1,2,1,0,4,1]);
    assert.equal(combine([x,x]).hours[0],420);
});
test('Calendar handles short and leap months, Monday edges, all year and reversed ranges',()=>{
    assert.equal(shiftMonth('2028-01-31',1),'2028-02-29');
    assert.equal(shiftMonth('2026-01-31',1),'2026-02-28');
    assert.deepEqual(windows(datesIn('2026-12'),false).map(x=>x.length),[6,7,7,7,4]);
    assert.equal(windows(datesIn('2028'),true).length,12);
    assert.equal(datesIn('2028').length,366);
    const ds=statusRange('2027-01-31','2026-12-01','Day off',empty);
    assert.equal(ds.length,62);assert.equal(ds[0].date,'2026-12-01');
    assert.throws(()=>statusRange('2027-02-01','2026-12-01','Day off',empty));
});
test('Owner settings and task lists accept legacy data, protect defaults and preserve entry type',()=>{
    const lists=checkLists([{kind:'category',id:'c',base:'Personal',label:'Reading'},{kind:'status',id:'s',base:'Completed',label:'Verified'}]);
    for(const body of [[],{tasks:[],lists,profile:'A'}])checkRecord({id:'tasks',body,revision:0});
    assert.throws(()=>checkLists([{...lists[0],label:'operations'}]));
    const d=make([{...item('Work','07:00','08:00'),categoryId:'c',statusId:'s'}]);
    assert.equal(resolveDay(d,lists).items[0].category,'Reading');
    const r=resolveDay(d,[]).items[0];
    assert.deepEqual([r.type,r.category,r.state],['Work','Operations','Pending']);
});

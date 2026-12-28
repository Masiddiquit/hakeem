import test from 'node:test';
import assert from 'node:assert/strict';
import { totals, validate, empty, minute, closeDay, csv, search } from '../public/time.js';
const date = '2026-12-21', start = date + 'T', after = '2026-12-22T';
const day = (items = []) => ({ ...empty(date), wake: start + '06:00', sleep: after + '02:00', items });
function item(type, a, b, id = type) { return { id, name: type, notes: '', type, start: a, end: b }; }
const late = item('Work', start + '23:00', after + '01:00');
const tea = item('Break', after + '00:15', after + '00:30');
test('A midnight break removes fifteen productive minutes', () => {
    const t = totals(validate(day([late, tea])));
    assert.equal(t.awake, 1200);
    assert.deepEqual(t.values, [105, 15, 0, 0, 1080]);
    assert.equal(totals(day([late])).values[0], 120);
});
test('History uses actual dates and half-open intervals', () => {
    const days = [day([late, tea])];
    const query = { from: '2026-12-22', to: '2026-12-22', at: '00:20' };
    assert.equal(search(days, query).length, 2);
    assert.equal(search(days, { ...query, at: '00:30' }).length, 1);
    assert.equal(search(days, { ...query, at: '01:00' }).length, 0);
    assert.equal(search(days, { ...query, at: '23:00', until: '01:00', q: 'break' }).length, 1);
    assert.equal(search(days, { ...query, from: '2025-12-22', to: '2025-12-22' }).length, 0);
});
test('Trips retain their full duration across personal and concurrent work', () => {
    const d = day([item('Travel', start + '09:00', start + '12:00'), item('Work', start + '09:30', start + '11:30'), item('Work', start + '10:30', start + '12:30', 'other'), item('Personal', start + '11:00', start + '11:15'), item('Delivery', start + '12:00', start + '13:00')]);
    assert.deepEqual(totals(validate(d)).values, [165, 15, 180, 60, 960]);
});
test('Days off preserve personal time and keep logged work out of productive and buffer', () => {
    for (const status of ['Day off', 'Vacation'])
        assert.deepEqual(totals({ ...day([late, tea]), status }).values, [0, 15, 0, 0, 1080]);
});
test('Invalid intervals, duplicate IDs and time outside wake window are blocked', () => {
    for (const rows of [[late, late], [item('Work', start + '05:00', start + '10:00')], [item('Work', start + '09:00', start + '08:30')], [item('Work', start + '09:00', after + '03:00')]])
        assert.throws(() => validate(day(rows)));
});
test('Closing a day only closes open rows and leaves the draft intact', () => {
    const old = { ...day([late, { ...tea, end: '' }]), sleep: '' };
    const closed = closeDay(old, after + '02:00');
    assert.equal(old.items[1].end, '');
    assert.equal(closed.items[0].end, after + '01:00');
    assert.equal(closed.items[1].end, after + '02:00');
});
test('New York daylight change uses elapsed minutes, rejects nonexistent times', () => {
    assert.equal(minute('2026-03-08T03:30') - minute('2026-03-08T01:30'), 60);
    assert.equal(minute('2026-11-01T02:30') - minute('2026-11-01T00:30'), 180);
    assert.throws(() => minute('2026-03-08T02:15'));
});
test('CSV quotes fields and escapes spreadsheet formulas', () => {
    assert.equal(csv([[' =1', '"task"']]), '\uFEFF"\' =1","""task"""');
});

test('One minute of personal time overrides work on a twelve-hour trip', () => {
    const trip = item('Travel', start+'06:00',start+'18:00');
    const d = {...day([trip, item('Work',start+'07:03', start+'10:07'),
        item('Personal',start+'10:06',start+'10:21')]),sleep:start+'18:00'};
    const t = totals(validate(d));
    assert.equal(t.awake,720);
    assert.deepEqual(t.values,[183,15,720,0,0]);
    assert.equal(t.runs.reduce((acc,r)=>acc+r.b-r.a,0),720);
});
test('Travel and delivery remain independent while work and personal overlap', () => {
    const d = {...day([item('Travel',start+'08:00',start+'16:00'),
        item('Travel',start+'09:00',start+'12:00','part'),
        item('Work',start+'09:00',start+'12:00'),
        item('Delivery',start+'10:00',start+'11:00'),
        item('Personal',start+'13:00',start+'15:00')]),wake:start+'08:00',sleep:start+'16:00'};
    assert.deepEqual(totals(validate(d)).values,[180,120,480,60,0]);
    d.items[4].start=start+'11:00';d.items[4].end=start+'13:00';
    assert.deepEqual(totals(validate(d)).values,[120,120,480,60,0]);
});
test('Untimed pending plans and cancellations stay off the clock', () => {
    const plan = {...item('Work','',''),state:'Pending'};
    const cancelled = {...late,state:'Cancelled',id:'past'};
    const d = validate(day([plan,cancelled]));
    assert.equal(totals(d).values[0],120);
    assert.equal(search([d],{state:'Pending'}).length,1);
    assert.equal(search([d],{at:'15:00'}).length,0);
    assert.equal(closeDay(d,d.sleep).items[0].state,'Pending');
    for(const state of ['Unrecognized','Completed','In Progress','On Hold'])
        assert.throws(()=>validate(day([{...plan,state}])));
});
test('Resume keeps hold history and excludes idle minutes, including after midnight',async()=>{
    const {resumeEntry,stateOf}=await import('../public/time.js');
    const held={...item('Work',start+'22:00',start+'23:00'),state:'On Hold'};
    assert.throws(()=>resumeEntry(held,start+'22:50','next'));
    const second=resumeEntry(held,start+'23:45','next');
    const d=validate({...day([held,second]),sleep:''});
    const now=minute(after+'00:30');
    assert.equal(totals(d,now).values[0],105);
    assert.equal(search([d],{at:'00:10',from:'2026-12-22'},now).length,1);
    assert.equal(search([d],{at:'23:30'},now).length,0);
    const closed=closeDay(d,after+'00:30');
    assert.deepEqual(closed.items.map(stateOf),['On Hold','Completed']);
    assert.equal(stateOf(late),'Completed');
    assert.equal(totals(closed,now).values[0],105);
});
test('Clock search skips missing spring minutes and finds both autumn hours',()=>{
    const interval=(date,start,end)=>({...empty(date),items:[item('Travel',date+'T'+start,date+'T'+end)]})
    const spring=interval('2026-03-08','01:00','04:00')
    assert.equal(search([spring],{at:'02:30'}).length,0)
    assert.equal(search([spring],{at:'03:30'}).length,1)
    const autumn=interval('2026-11-01','01:55','02:05')
    assert.equal(search([autumn],{at:'01:10'}).length,1)
    assert.equal(search([autumn],{at:'02:05'}).length,0)
})
test('Historical pending start alone adds no fictitious minute to time search',()=>{
    const pending={...late,state:'Pending',end:''}
    assert.equal(search([day([pending])],{at:'23:00'}).length,0)
    assert.equal(search([day([pending])],{state:'Pending'}).length,1)
    assert.throws(()=>validate(day([{...pending,start:0}])))
})

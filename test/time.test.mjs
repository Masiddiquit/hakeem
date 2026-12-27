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
test('Simultaneous work, travel, personal and delivery balance exactly', () => {
    const d = day([item('Travel', start + '09:00', start + '12:00'), item('Work', start + '09:30', start + '11:30'), item('Work', start + '10:30', start + '12:30', 'other'), item('Personal', start + '11:00', start + '11:15'), item('Delivery', start + '12:00', start + '13:00')]);
    assert.deepEqual(totals(validate(d)).values, [165, 15, 30, 30, 960]);
});
test('Days off retain activities, including voluntary work', () => {
    for (const status of ['Day off', 'Vacation'])
        assert.deepEqual(totals({ ...day([late, tea]), status }).values, [105, 15, 0, 0, 1080]);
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

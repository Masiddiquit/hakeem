// Hakeem uses explicit local calendar dates. Every duration is elapsed UTC minutes.
const zone = 'America/New_York';
const formatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
export const local = (ms = Date.now()) => formatter.format(ms).replace(' ', 'T');
export const nextDate = (date, n = 1) => new Date(Date.parse(date + 'T12:00Z') + n * 86400000).toISOString().slice(0, 10);
export const types = ['Work', 'Personal', 'Break', 'Travel', 'Delivery'];
export const statuses = ['Working', 'Half day', 'Day off', 'Vacation'];
export const buckets = ['Productive', 'Personal & breaks', 'Time travelled', 'Delivery', 'Buffer'];
export const activityStates = ['Pending', 'In Progress', 'Completed', 'On Hold', 'Cancelled'];
// Older records have only an end time to identify their state.
export const stateOf = r => r.state ?? (r.end ? 'Completed' : 'In Progress');
export const running = r => !!r.start && !r.end && stateOf(r) === 'In Progress';
export function resumeEntry(row, start, id) {
    if (stateOf(row) !== 'On Hold' || !row.end || minute(start) < minute(row.end))
        throw Error('Resume at or after the hold time.');
    return { ...row, id, start, end: '', state: 'In Progress', resumedFrom: row.id };
}
const cache = new Map();
export function minute(s) {
    if (cache.has(s))
        return cache.get(s);
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s))
        throw Error('Enter the full date and time.');
    const base = Date.parse(s + 'Z');
    if (Number.isFinite(base)) {
        // Fall-back ambiguity defaults to the earlier occurrence.
        for (const h of [4, 5]) {
            const ms = base + h * 3600000;
            if (local(ms) === s) {
                cache.set(s, ms / 60000);
                return ms / 60000;
            }
        }
    }
    throw Error('Invalid Eastern time. Check for a daylight saving change.');
}
export const fmt = m => [m >= 60 ? Math.floor(m / 60) + 'h' : '', m % 60 || !m ? (m % 60) + 'm' : ''].filter(Boolean).join(' ');
export const stamp = m => local(m * 60000);
export const empty = date => ({ date, wake: '', sleep: '', status: 'Working', items: [] });
export function validate(day) {
    const { date, wake, sleep, status, items } = day;
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || !statuses.includes(status) || !Array.isArray(items))
        throw Error('Invalid day.');
    minute(date + 'T12:00');
    if (!wake || wake.slice(0, 10) !== date)
        throw Error('Set wake-up time on the selected day first.');
    const start = minute(wake), limit = minute(nextDate(date, 2) + 'T00:00');
    const stop = sleep ? minute(sleep) : limit;
    if (stop <= start || stop > limit)
        throw Error('Bedtime must follow wake-up on this date or the next.');
    const seen = new Set();
    for (const r of items) {
        if ((r.category!==undefined&&(typeof r.category!=='string'||r.category.length>80))||typeof r.name !== 'string' || !r.name.trim() || r.name.length > 160 || typeof r.notes !== 'string' || r.notes.length > 3000 || !types.includes(r.type) || !usableId(r.id) || seen.has(r.id))
            throw Error('Check activity details.');
        seen.add(r.id);
        if (!activityStates.includes(stateOf(r)) || (r.resumedFrom !== undefined && !usableId(r.resumedFrom)))
            throw Error('Choose a valid activity status.');
        if (!r.start && !r.end && ['Pending', 'Cancelled'].includes(stateOf(r))) continue;
        if (!r.start) throw Error('Enter the start time.');
        if (r.end && stateOf(r) === 'In Progress') throw Error('Clear the end time for an activity in progress.');
        if (!r.end && !running(r)) throw Error('Enter when this activity stopped.');
        const a = minute(r.start), z = r.end ? minute(r.end) : null;
        if (a < start || a >= stop || z > stop)
            throw Error('Activity outside your waking day. Check dates, wake time and bedtime.');
        if (z !== null && z <= a)
            throw Error('End must follow start. For an overnight activity choose the next date.');
        if (!z && sleep)
            throw Error('Finish all open activities before saving bedtime.');
    }
    const resumed = new Set();
    for (const r of items.filter(r => r.resumedFrom)) {
        const prior = items.find(t => t.id === r.resumedFrom);
        if (!prior || !['On Hold','Pending'].includes(stateOf(prior)) || !prior.end || !r.start || minute(r.start) < minute(prior.end) || resumed.has(prior.id))
            throw Error('Check the linked hold and resume times. Keep the earlier interval on hold.');
        resumed.add(prior.id);
    }
    return day;
}
export const usableId = s => typeof s === 'string' && /^[a-zA-Z0-9-]{1,60}$/.test(s);
export function closeDay(day, sleep) {
    if (!sleep)
        throw Error('Enter a bedtime.');
    return validate({ ...day, sleep, items: day.items.map(r => running(r) ? { ...r, end: sleep, state: 'Completed' } : r) });
}
// A live day can run past midnight. Never extend an old, forgotten timer indefinitely.
export function isLive(day, now) {
    const date = stamp(now).slice(0,10);
    return !day.sleep && (date === day.date || (date === nextDate(day.date) &&
        day.items.some(r => running(r) && minute(r.start) <= now)));
}
export function elapsed(r, day, now) {
    if (!r.start) return 0;
    if (r.end) return minute(r.end) - minute(r.start);
    return isLive(day, now) ? Math.max(0, now - minute(r.start)) : 0;
}
export function totals(day, now = Math.floor(Date.now() / 60000)) {
    const values = [0, 0, 0, 0, 0], runs = [];
    if (!day.wake) return { awake: 0, values, runs };
    const start = minute(day.wake);
    const live = isLive(day, now);
    const rows = day.items.filter(r => r.start).map(r => ({
        a: minute(r.start),
        b: r.end ? minute(r.end) : live ? now : minute(r.start),
        k: [0, 1, 1, 2, 3][types.indexOf(r.type)]
    }));
    const end = day.sleep ? minute(day.sleep) : Math.max(start, live ? now : start, ...rows.map(r => r.b));
    // Changes at each boundary let simultaneous entries of the same type count once.
    const events = new Map([[start, []], [end, []]]);
    for (const {a,b,k} of rows) {
        if (b <= a) continue;
        for (const [t, delta] of [[Math.max(start,a),1],[Math.min(end,b),-1]]) {
            if (!events.has(t)) events.set(t, []);
            events.get(t).push([k,delta]);
        }
    }
    const active = [0,0,0,0];
    let a = start;
    for (const b of [...events.keys()].sort((x,y) => x-y)) {
        if (b > a) {
            const minutes = b - a;
            if (active[1]) values[1] += minutes;
            else if (active[0]) values[0] += minutes;
            if (active[2]) values[2] += minutes;
            if (active[3]) values[3] += minutes;
            // Only the single-colour overview strip needs a paint order.
            const k = [1,0,2,3].find(index => active[index]) ?? 4;
            if (k === 4) values[4] += minutes;
            if (runs.at(-1)?.k === k) runs.at(-1).b = b;
            else runs.push({a,b,k});
        }
        for (const [k,delta] of events.get(b)) active[k] += delta;
        a = b;
    }
    return { awake: end - start, values, runs };
}
// Find overlaps on actual calendar dates, even for the night after the wake date.
// 'until' is inclusive at minute precision. A single time selects that minute.
export function search(days, { from = '', to = '', at = '', until = '', type = '', q = '', state = '' }, now = Math.floor(Date.now() / 60000)) {
    if (from && to && from > to)
        throw Error('Check the date range.');
    const found = [];
    for (const day of days)
        for (const r of day.items) {
            if (state && stateOf(r) !== state) continue;
            if (type && type !== r.type)
                continue;
            if (![r.name, r.notes, r.category, r.type, day.status, stateOf(r)].join(' ').toLowerCase().includes(q.trim().toLowerCase()))
                continue;
            if (!r.start) {
                if (!at && !until && (!from || day.date >= from) && (!to || day.date <= to))
                    found.push({ ...r, date: day.date, status: day.status });
                continue;
            }
            const a = minute(r.start);
            const b = r.end ? minute(r.end) : isLive(day, now) ? Math.max(a + 1, now) : a + 1;
            const first = r.start.slice(0, 10), last = stamp(b - 1).slice(0, 10);
            for (let d = first; d <= last; d = nextDate(d)) {
                if ((from && d < from) || (to && d > to))
                    continue;
                const lo = d === first ? r.start.slice(11) : '00:00', hi = d === last ? stamp(b - 1).slice(11) : '23:59';
                const top = until || at || '23:59', bottom = at || '00:00';
                if (bottom <= top ? lo <= top && hi >= bottom : lo <= top || hi >= bottom) {
                    found.push({ ...r, date: day.date, status: day.status });
                    break;
                }
            }
        }
    return found.sort((a, b) => (b.start || b.date).localeCompare(a.start || a.date));
}
export function csv(table) {
    return '\uFEFF' + table.map(row => row.map(value => {
        const s = String(value ?? '');
        return '"' + (/^\s*[=+@-]|^[\t\r\n]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"';
    }).join(',')).join('\r\n');
}

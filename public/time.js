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
export const buckets = ['Work', 'Personal', 'Travel only', 'Delivery only', 'Buffer'];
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
        const a = minute(r.start), z = r.end ? minute(r.end) : null;
        if (a < start || a >= stop || z > stop)
            throw Error('Activity outside your waking day. Check dates, wake time and bedtime.');
        if (z !== null && z <= a)
            throw Error('End must follow start. For an overnight activity choose the next date.');
        if (!z && sleep)
            throw Error('Finish all open activities before saving bedtime.');
    }
    return day;
}
export const usableId = s => typeof s === 'string' && /^[a-zA-Z0-9-]{1,60}$/.test(s);
export function closeDay(day, sleep) {
    if (!sleep)
        throw Error('Enter a bedtime.');
    return validate({ ...day, sleep, items: day.items.map(r => r.end ? r : { ...r, end: sleep }) });
}
export function totals(day, now = Math.floor(Date.now() / 60000)) {
    const values = [0, 0, 0, 0, 0], runs = [];
    if (!day.wake)
        return { awake: 0, values, runs };
    const start = minute(day.wake);
    const last = Math.max(start, ...day.items.map(r => minute(r.end || r.start)));
    const current = stamp(now).slice(0, 10);
    const end = day.sleep ? minute(day.sleep) : Math.max(last, day.date === current ? now : start);
    const rows = day.items.map(r => ({
        a: Math.max(start, minute(r.start)),
        b: Math.min(end, r.end ? minute(r.end) : day.date === current ? now : start),
        k: [0, 1, 1, 2, 3][types.indexOf(r.type)]
    }));
    const points = [...new Set([start, end, ...rows.flatMap(r => [r.a, r.b])])].filter(p => p >= start && p <= end).sort((a, b) => a - b);
    for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        const k = [1, 0, 2, 3].find(k => rows.some(r => r.k === k && r.a <= a && r.b > a)) ?? 4;
        values[k] += b - a;
        if (runs.at(-1)?.k === k)
            runs.at(-1).b = b;
        else
            runs.push({ a, b, k });
    }
    return { awake: end - start, values, runs };
}
// Find overlaps on actual calendar dates, even for the night after the wake date.
// 'until' is inclusive at minute precision. A single time selects that minute.
export function search(days, { from = '', to = '', at = '', until = '', type = '', q = '' }, now = Math.floor(Date.now() / 60000)) {
    if (from && to && from > to)
        throw Error('Check the date range.');
    const found = [];
    for (const day of days)
        for (const r of day.items) {
            if (type && type !== r.type)
                continue;
            if (![r.name, r.notes, r.category, r.type, day.status].join(' ').toLowerCase().includes(q.trim().toLowerCase()))
                continue;
            const a = minute(r.start);
            const b = r.end ? minute(r.end) : day.date === stamp(now).slice(0, 10) ? Math.max(a + 1, now) : a + 1;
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
    return found.sort((a, b) => b.start.localeCompare(a.start));
}
export function csv(table) {
    return '\uFEFF' + table.map(row => row.map(value => {
        const s = String(value ?? '');
        return '"' + (/^\s*[=+@-]|^[\t\r\n]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"';
    }).join(',')).join('\r\n');
}

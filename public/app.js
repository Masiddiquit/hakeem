import { local, nextDate, stamp, minute, fmt, empty, validate, closeDay, totals, search, csv, buckets, types, statuses } from './time.js';
const $ = s => document.querySelector(s), app = $('#app'), modal = $('#modal');
const preview = false;
const today = () => local().slice(0, 10);
let date = today(), view = 'Today', token = '', records = new Map(), filter = {}, busy = false;
let theme = localStorage.getItem('appearance') || 'System';
const sys = matchMedia('(prefers-color-scheme: dark)');
function appearance() { document.documentElement.dataset.theme = (theme === 'System' ? (sys.matches ? 'Dark' : 'Light') : theme).toLowerCase(); }
sys.onchange = appearance;
appearance();
const esc = x => String(x ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const pretty = d => new Date(d + 'T12:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const clock = s => s ? ((+s.slice(11, 13) % 12) || 12) + s.slice(13, 16) + (+s.slice(11, 13) < 12 ? ' AM' : ' PM') : 'Open';
const period = r => clock(r.start) + ' – ' + clock(r.end) + (r.end && r.start.slice(0, 10) !== r.end.slice(0, 10) ? ' (+1 day)' : '');
const brand = '<div class="brand"><i></i>Hakeem</div>';
const paths = {
    Today: 'M3 11L12 3L21 11V21H15V14H9V21H3Z',
    Timeline: 'M3 5H12V9H3ZM8 12H21V16H8ZM4 19H14',
    History: 'M3 6H21V21H3ZM3 11H21M8 3V8M16 3V8',
    Reports: 'M12 2V15M6 10L12 16L18 10M3 16V21H21V16',
    Tasks: 'M3 6L5 8L9 3M12 6H21M3 16L5 18L9 13M12 16H21',
    Connections: 'M3 12L10 9L12 2L14 9L21 12L14 14L12 22L10 14Z',
    Settings: 'M2 6H9M15 6H22M2 18H13M19 18H22M9 3H15V9H9ZM13 15H19V21H13Z',
    Work: 'M2 7H22V20H2ZM8 7V4H16V7M2 12H22M12 11V14',
    Personal: 'M12 21C10 19 2 13 2 8C2 2 10 2 12 7C14 2 22 2 22 8C22 13 14 19 12 21Z',
    Break: 'M3 8H17V14Q17 19 12 19H8Q3 19 3 14ZM17 9H21V13H17M7 3V5M13 3V5',
    Travel: 'M3 11L21 3L14 21L11 14Z', Delivery: 'M3 7L12 3L21 7V17L12 22L3 17ZM3 7L12 12L21 7M12 12V22'
};
const icon = k => '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="' + paths[k] + '"/></svg>';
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
    modal.innerHTML = top(name, btn('cancel', 'Close', 'link')) + s + '<p role="alert" class="bad" id="error"></p>';
    if (!modal.open)
        modal.showModal();
}
const problem = e => modal.open ? $('#error').textContent = e.message : say(e.message);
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
function login() {
    app.innerHTML = '<div class="login">' + brand + card('<h1>Welcome back</h1><p>This workspace is private. Sign in with the owner account.</p><form id="login" class="stack">' + field('email', 'Email', '', 'email', 'autocomplete="username" required') + field('password', 'Password', '', 'password', 'autocomplete="current-password" required') + '<button class="main">Sign in</button></form>') + '</div>';
}
async function save(id, body) {
    const revision = records.get(id)?.revision || 0;
    const row = preview ? { id, body, revision: revision + 1 } : await api('POST', { id, body, revision });
    records.set(id, row);
    modal.close();
    render();
    say(preview ? 'Preview updated for this session.' : 'Saved.');
}
const art = '<svg viewBox="0 0 1000 175" preserveAspectRatio="none" aria-hidden="true"><circle cx="760" cy="77" r="56" fill="#fcdf98" opacity=".28"/><circle class="sun" cx="760" cy="77" r="37" fill="#ffe29c"/><g class="ridge"><path fill="#80bcae" d="M0 148Q120 116 259 140T501 106T716 117T876 79T1000 58V175H0Z"/><path fill="#519c90" d="M0 125Q165 173 368 134T603 145T800 111T1000 86V175H0Z"/><path fill="#237976" d="M0 161Q200 129 377 162T760 136T1000 100V175H0Z"/><path fill="#17535a" d="M0 175Q180 138 460 175T821 147T1000 114V175Z"/></g></svg>';
function row(r, withDay = false) {
    const dur = r.end ? fmt(minute(r.end) - minute(r.start)) : 'Open';
    const co = colors[[0, 1, 1, 2, 3][types.indexOf(r.type)]];
    return '<div class="row"><span class="dot" style="--co:' + co + '">' + icon(r.type) + '</span><div><strong>' + esc(r.name) + '</strong><small>' + (withDay ? pretty(r.start.slice(0, 10)) + ' · ' : '') + period(r) + ' · ' + esc(r.type) + '</small>' + (r.notes ? '<p class="notes">' + esc(r.notes) + '</p>' : '') + '</div><b>' + dur + '</b>' + btn('edit|' + (r.date || date) + '|' + r.id, 'Edit', 'link') + '</div>';
}
function balance(d) {
    const { runs, values, awake } = totals(d);
    let last = 0;
    const ring = values.map((v, i) => colors[i] + ' ' + last + '% ' + (last += 100 * v / (awake || 1)) + '%').join(',');
    const legend = buckets.map((k, i) => '<div class="flex legend"><span><i class="key" style="background:' + colors[i] + '"></i>' + k + '</span><b>' + fmt(values[i]) + '</b></div>').join('');
    const strips = runs.map(({ a, b, k }) => '<span title="' + buckets[k] + ' · ' + fmt(b - a) + '" style="flex:' + (b - a) + ';background:' + colors[k] + '"></span>').join('');
    return { awake, legend, bar: '<div class="strip">' + strips + '</div>', ring: '<div class="ring" style="background:' + (awake ? 'conic-gradient(' + ring + ')' : 'var(--weak)') + '"><div><b>' + fmt(awake) + '</b><small>awake</small></div></div>' };
}
function dashboard(d) {
    const { awake, bar, legend, ring } = balance(d);
    const sorted = [...d.items].sort((a, b) => a.start.localeCompare(b.start));
    const last = sorted.map(r => r.end || r.start).sort().at(-1);
    const title = d.wake ? clock(d.wake) + ' – ' + (d.sleep ? clock(d.sleep) + (d.sleep.slice(0, 10) !== date ? ' (+1 day)' : '') : date === today() ? 'now' : last ? clock(last) + ' (partial)' : 'open') : 'Choose your wake-up time';
    const actions = btn('bounds', d.wake ? (d.sleep ? 'Edit day' : 'End day') : 'Start day', 'main');
    const hero = '<div class="hero">' + art + '<div><span class="cap">TIME AWAKE</span><b>' + fmt(awake) + '</b><p>' + title + '</p></div>' + actions + '</div>';
    const list = (view === 'Today' ? sorted.reverse().slice(0, 5) : sorted).map(r => row(r)).join('') || '<p>No activities yet. Start with your wake-up time.</p>';
    return hero + card(top('Day at a glance', btn('bounds', esc(d.status) + ' · Edit times', 'link')) + bar + '<div class="flex"><small>' + title + '</small><small>' + sorted.length + ' activities</small></div>') +
        '<div class="split">' + card(top(view === 'Today' ? 'Recent activities' : 'All activities', view === 'Today' ? btn('nav|Timeline', 'See all', 'link') : btn('nav|Reports', 'Download', 'link')) + list) + card(top('Time balance') + ring + legend + '<p>Personal time includes breaks. Travel and delivery show only time left after overlaps.</p>') + '</div>';
}
function resultRows() {
    const rows = search(days(), filter);
    const details = [filter.q, filter.type, filter.from && 'From ' + filter.from, filter.to && 'Through ' + filter.to, filter.at, filter.until].filter(Boolean).map(esc).join(' · ');
    return card(top(rows.length + ' matching activities') + '<p>' + details + '</p>' + rows.map(x => row(x, true)).join('') + (rows.length ? '' : '<p>Try a wider date range or clear filters.</p>'));
}
function history() {
    const f = filter;
    const form = '<form id="find"><div class="grid filters">' + field('q', 'Activity or description', f.q, 'search') + select('type', 'Activity type', ['', ...types], f.type) + field('from', 'From date', f.from, 'date') + field('to', 'Through date', f.to, 'date') + field('at', 'At time or from', f.at, 'time') + field('until', 'Through time', f.until, 'time') + '</div><p>Use one time to see what was happening at that minute. Dates follow the calendar in Eastern time.</p><div class="actions"><button class="main">Search history</button>' + btn('range|30', 'Last 30 days') + btn('range|365', 'Last year') + btn('range|0', 'Clear') + '</div></form>';
    return card(top('Find an activity') + form) + reportButtons(true) + resultRows();
}
function reportButtons(filtered) {
    return '<div class="actions no-print" style="margin-bottom:18px">' + btn(filtered ? 'matches' : 'csv', 'Download CSV', 'main') + btn('html', 'Download HTML') + btn('print', 'Print / save PDF') + (filtered ? '' : btn('backup', 'Download JSON backup')) + '</div>';
}
function report() {
    const d = day(), { legend, bar, awake } = balance(d);
    return card(top('Daily report', btn('choose', 'Choose day', 'link')) + '<p>' + pretty(date) + ' · ' + fmt(awake) + ' awake · ' + esc(d.status) + ' · ' + (d.wake ? clock(d.wake) + ' – ' + clock(d.sleep) : 'No records') + '</p>' + bar + legend) + reportButtons(false) + card(top('Activity details') + d.items.slice().sort((a, b) => a.start.localeCompare(b.start)).map(x => row(x)).join('') + '<p>Use History to download a filtered report across multiple dates.</p>');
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
    const found = matches ? search(days(), filter) : d.items.map(r => ({ ...r, date, status: d.status }));
    const rows = [['Wake date', 'Day status', 'Activity', 'Type', 'Start (Eastern)', 'End (Eastern)', 'Elapsed minutes', 'Notes'], ...found.map(r => [r.date, r.status, r.name, r.type, r.start, r.end, r.end ? minute(r.end) - minute(r.start) : '', r.notes])];
    if (!matches)
        rows.push([], ['Wake', 'Sleep', 'Awake minutes', ...buckets.map(s => s + ' minutes')], [d.wake, d.sleep, totals(d).awake, ...totals(d).values]);
    download('Hakeem-' + (matches ? 'history' : date) + '.csv', csv(rows), 'text/csv;charset=utf-8');
}
function taskView() {
    return card(top('Personal tasks', btn('newTask', 'Add task', 'main')) + '<p>Due dates are private reminders on this list. Calendar sync is off.</p>' + tasks().map(r => '<div class="row"><div><strong>' + esc(r.name) + '</strong><small>' + esc(r.due || 'No due date') + ' · ' + (r.done ? 'Completed' : 'Open') + '</small></div>' + btn('toggle|' + r.id, r.done ? 'Reopen' : 'Complete') + btn('removeTask|' + r.id, 'Remove', 'link') + '</div>').join(''));
}
function connections() {
    return card(top('Connection status') + '<p>Only the tracker and tasks are enabled in this release.</p>' + [
        ['Hermes', 'Future voice and chat drafts will need approval before saving.'],
        ['Personal Gmail', 'Inbox summaries require read permission. Sending a recap is a separate permission.'],
        ['University email', 'Your school may require approval from its IT administrator.'],
        ['Calendar', 'Planned events and actual activity records stay separate.']
    ].map(([name, info]) => '<div class="row"><div><b>' + name + '</b><p>' + info + '</p></div><small>Not connected</small></div>').join(''));
}
function settings() {
    return card(top('Appearance') + '<p>Follow this device or select a theme.</p><div class="actions">' + ['System', 'Light', 'Dark'].map(x => btn('theme|' + x, x, x === theme ? 'main' : '')).join('') + '</div>') + card(top('Personal workspace') + '<p>Eastern time · America/New_York</p><p>Keep exports private. Backups contain all saved days and tasks in plain text.</p><div class="actions">' + btn('backup', 'Export backup') + (preview ? '' : btn('reload', 'Refresh records') + btn('logout', 'Sign out')) + '</div>');
}
const views = { Today: dashboard, Timeline: dashboard, History: history, Reports: report, Tasks: taskView, Connections: connections, Settings: settings };
function render() {
    const menu = Object.keys(views).map(k => btn('nav|' + k, icon(k) + k, k === view ? 'active' : '')).join('');
    const tracking = ['Today', 'Timeline', 'Reports'].includes(view);
    const heading = view === 'Today' ? 'Your day' : view;
    app.innerHTML = '<aside>' + brand + '<nav>' + menu + '</nav><div class="foot"><small>' + (preview ? 'Sample workspace' : 'Owner workspace') + '</small>' + (preview ? '' : btn('logout', 'Sign out', 'link')) + '</div></aside><main>' +
        (preview ? '<div class="banner no-print">Local preview · Sample data only. Changes disappear when you reload. No account or server connection.</div>' : '') +
        '<header><div><h1>' + heading + '</h1><p>' + (tracking ? pretty(date) + ' · ' : '') + 'Eastern time</p></div><div class="actions">' + (tracking ? btn('choose', 'Change date') : '') + btn('nav|History', icon('History') + ' Search') + (tracking ? btn('add', '+ Add activity', 'main') : '') + '</div></header>' + views[view](day()) + '</main>';
}
const submit = s => '<button class="main">' + s + '</button>';
let pending = null;
function review(name, body, info, id = date) {
    pending = { id, body };
    openModal(name, '<p>' + esc(info) + '</p><div class="actions">' + btn('confirm', 'Approve & save', 'main') + btn('cancel', 'Cancel') + '</div>');
}
function activity(r) {
    const d = day();
    if (!d.wake) {
        bounds();
        return;
    }
    const start = r?.start || (d.sleep || date !== today() ? d.wake : local());
    openModal(r ? 'Edit activity' : 'New activity', '<form id="activity" class="stack">' + field('name', 'Name', r?.name, 'text', 'required maxlength="160"') +
        select('type', 'Type', types, r?.type || 'Work') +
        '<div class="grid dates">' + field('start', 'Start', start, 'datetime-local', 'required') + field('end', 'End · optional', r?.end, 'datetime-local') + '</div>' +
        '<label>Notes<textarea name="notes" maxlength="3000" rows="3">' + esc(r?.notes) + '</textarea></label><input type="hidden" name="id" value="' + esc(r?.id || newId()) + '">' +
        '<div class="actions">' + submit('Review activity') + (r ? btn('delete|' + r.id, 'Delete…', 'bad') : '') + '</div></form>');
}
function bounds() {
    const d = day();
    openModal('Waking day', '<p>Choose the actual sleep date, even if it falls after midnight. Leave it blank to keep the day open.</p><form id="bounds" class="stack">' + select('status', 'Work status', statuses, d.status) + field('wake', 'Wake-up', d.wake || date + 'T' + (date === today() ? local().slice(11) : '07:00'), 'datetime-local', 'required') + field('sleep', 'Bedtime', d.sleep, 'datetime-local') + '<div class="actions">' + btn('now', 'Use current bedtime') + submit('Review day') + '</div></form>');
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
    const gaps = totals(updated).runs.filter(r => r.k === 4);
    openModal('Close your day', '<p>' + esc(d.status) + ' · ' + esc(d.wake.replace('T', ' ')) + ' to ' + esc(d.sleep.replace('T', ' ')) + '</p>' +
        '<form id="close"><h3>' + open.length + ' open activities</h3>' + open.map(r => field(r.id, esc(r.name) + ' · end', d.sleep, 'datetime-local', 'required')).join('') +
        '<p>' + gaps.length + ' unrecorded intervals at the proposed end times</p>' + gaps.map(g => '<small>' + stamp(g.a).replace('T', ' ') + ' – ' + clock(stamp(g.b)) + ' · ' + fmt(g.b - g.a) + '</small>').join('') + '<p>Any remaining gaps will stay as buffer. Email is not connected.</p><div class="actions">' + submit('Approve & close day') + btn('cancel', 'Go back') + '</div></form>');
}
async function action(value) {
    const [k, a, id] = value.split('|');
    switch (k) {
        case 'nav':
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
            localStorage.setItem('appearance', theme);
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
        case 'logout': {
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
        case 'login':
            token = (await api('POST', { login: true, ...values })).token;
            await load();
            render();
            break;
        case 'choose':
            date = values.date;
            modal.close();
            render();
            break;
        case 'find':
            search(days(), values);
            filter = values;
            render();
            break;
        case 'activity': {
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

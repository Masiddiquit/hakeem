import {checkTask} from '../public/task-details.js'
import {authenticate} from '../lib/session.js';
import {checkLists} from '../public/ledger.js';
import { validate, usableId, minute } from '../public/time.js';
export function checkRecord({ id, body, revision }) {
    if (!Number.isSafeInteger(revision) || revision < 0 || JSON.stringify(body).length > 300000)
        throw Error();
    if (id === 'tasks') {
        if (!Array.isArray(body)) {
            checkLists(body.lists);
            if (typeof body.profile!=='string' || body.profile.length>60) throw Error();
            const shared=body.sharedTaskLists??[]
            const named=body.taskListNames??[...new Set(body.tasks.map(t=>t.listName).filter(Boolean))]
            if(!Array.isArray(named)||new Set(named).size!==named.length||
              named.some(v=>typeof v!=='string'||!v||v!==v.trim()||v.length>80)||
              body.tasks.some(t=>t.listName&&!named.includes(t.listName))||
              !Array.isArray(shared)||new Set(shared).size!==shared.length||shared.some(v=>!named.includes(v)))throw Error()
            body=body.tasks;
        }
        if (!Array.isArray(body) || body.some(r => (r.listName!==undefined && (typeof r.listName!=="string"||r.listName.length>80||r.listName!==r.listName.trim())) || !usableId(r.id) || (r.notes!==undefined && (typeof r.notes!=='string'||r.notes.length>3000)) || typeof r.name !== 'string' || !r.name.trim() || r.name.length > 200 || typeof r.done !== 'boolean' || typeof r.due !== 'string' || !/^([0-9]{4}-[0-9]{2}-[0-9]{2})?$/.test(r.due)))
            throw Error();
        if (new Set(body.map(t=>t.id)).size!==body.length)throw Error();
        for(const t of body){checkTask(t);if(t.due)minute(t.due+'T12:00')}
    }
    else if (!id || validate(body).date !== id)
        throw Error();
}

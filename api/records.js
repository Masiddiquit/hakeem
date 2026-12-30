import {authenticate} from '../lib/session.js';
import {checkLists} from '../public/ledger.js';
import { validate, usableId, minute } from '../public/time.js';
import {rpc} from '../lib/remote.js';
import {createHash,randomBytes} from 'node:crypto';
export function checkRecord({ id, body, revision }) {
    if (!Number.isSafeInteger(revision) || revision < 0 || JSON.stringify(body).length > 300000)
        throw Error();
    if (id === 'tasks') {
        if (!Array.isArray(body)) {
            checkLists(body.lists);
            if (typeof body.profile!=='string' || body.profile.length>60) throw Error();
            const shared=body.sharedTaskLists??[]
            if(!Array.isArray(shared)||shared.some(v=>typeof v!=='string'||!v||v.length>80||!body.tasks.some(t=>t.listName===v)))throw Error()
            body=body.tasks;
        }
        if (!Array.isArray(body) || body.some(r => (r.listName!==undefined && (typeof r.listName!=="string"||r.listName.length>80||r.listName!==r.listName.trim())) || !usableId(r.id) || (r.notes!==undefined && (typeof r.notes!=='string'||r.notes.length>3000)) || typeof r.name !== 'string' || !r.name.trim() || r.name.length > 200 || typeof r.done !== 'boolean' || typeof r.due !== 'string' || !/^([0-9]{4}-[0-9]{2}-[0-9]{2})?$/.test(r.due)))
            throw Error();
        if (new Set(body.map(t=>t.id)).size!==body.length)throw Error();
        for(const t of body)if(t.due)minute(t.due+'T12:00');
    }
    else if (!id || validate(body).date !== id)
        throw Error();
}
export default async function handle(req, res) {
    const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key, OWNER_UID: uid } = process.env;
    const send = (status, data) => res.status(status).json(data);
    res.setHeader('Cache-Control', 'private, no-store');
    if (!url || !key || !uid)
        return send(503, { error: 'Owner configuration is incomplete.' });
    if (!['GET', 'POST'].includes(req.method))
        return send(405, { error: 'Unsupported request.' });
    try {
        const session = await authenticate(req,res,{uid,url,key});
        if (session.status) return send(session.status, session.data);
        const {auth,owner,call} = session;
        if (req.method === 'POST' && req.body?.activate === true) {
            const {password} = req.body;
            if(typeof password!=='string'||password.length<12||password.length>128)
                return send(400,{error:'Use a password between 12 and 128 characters.'});
            const result=await call('/auth/v1/user',{method:'PUT',body:JSON.stringify({password})});
            if(!result.ok)return send(400,{error:'The password was not updated. Check the invitation and try a stronger password.'});
            await call('/auth/v1/logout?scope=local',{method:'POST'});
            return send(200,{ok:true});
        }
        if (req.method==='POST' && req.body?.bridge){
            const {bridge:op,service,id}=req.body
            if(!['pair','revoke','list','approve','discard','queue','smart','undo','city','check_in'].includes(op))
                return send(400,{error:'Unknown request.'})
            let p={}, secret
            if(op==='pair'||op==='revoke'){
                if(!['hermes','mail'].includes(service))return send(400,{error:'Check service.'})
                p={service}
                if(op==='pair'){
                    secret='hk_'+randomBytes(32).toString('hex')
                    p.digest=createHash('sha256').update(secret).digest('hex')
                }
            }
            if(op==='approve'){
                const {target,body,revision,settingsRevision}=req.body
                try{checkRecord({id:target,body,revision})}
                catch{return send(400,{error:'Check the proposed record.'})}
                p={id,target,body,revision,settingsRevision}
            }
            if(op==='discard'||op==='undo')p={id}
            if(op==='check_in'){
                const {city,version,ref}=req.body
                if(!['New York','Philadelphia'].includes(city)||!Number.isSafeInteger(version)||version<0||!usableId(ref))
                    return send(400,{error:'Refresh and select a city.'})
                p={city,version,ref}
            }
            if(op==='smart')p={enabled:req.body.enabled,paired:req.body.paired}
            if(op==='queue'){
                const {date,message,settingsRevision,revision}=req.body
                if(typeof message!=='string'||!message.trim()||message.length>60000)return send(400,{error:'Review the recap length.'})
                p={date,message,settingsRevision,revision}
            }
            const data=await rpc(op,p,{Authorization:auth})
            if(!data)return send(409,{error:'Check the connection in Assistant.'})
            if(data.conflict&&op==='check_in')return send(409,{error:'Your city changed elsewhere. Reopen the city picker to check it.'})
            if(data.conflict)return send(409,{error:'Records changed. Refresh in Assistant and review again.'})
            if(data.duplicate)return send(409,{error:'Already queued or sent. Check email history.'})
            return send(200,{...data,secret,email:owner.email?.toLowerCase()})
        }
        const base = '/rest/v1/hakeem_records';
        if (req.method === 'GET') {
            const offset = Number(req.query?.offset || 0);
            if (!Number.isSafeInteger(offset) || offset < 0)
                return send(400, { error: 'Invalid page.' });
            const r = await call(base + '?select=id,body,revision&order=id.asc&limit=50&offset=' + offset);
            if (!r.ok)
                throw Error();
            return send(200, await r.json());
        }
        try {
            checkRecord(req.body);
        }
        catch {
            return send(400, { error: 'Check the date, times and content.' });
        }
        const { id, body, revision } = req.body;
        const r = await call(base + (revision ? '?id=eq.' + id + '&revision=eq.' + revision : ''), {
            method: revision ? 'PATCH' : 'POST', headers: { Prefer: 'return=representation' },
            body: JSON.stringify({ id, body, revision: revision + 1 })
        });
        if (r.status === 409)
            return send(409, { error: 'Day already exists. Reload and compare.' });
        if (!r.ok)
            throw Error();
        const [record] = await r.json();
        return record ? send(200, record) : send(409, { error: 'A newer version exists. Copy your changes and reload.' });
    }
    catch {
        return send(502, { error: 'Could not verify the database response. Reload before retrying.' });
    }
}

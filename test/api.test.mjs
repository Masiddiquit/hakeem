import test from 'node:test';
import assert from 'node:assert/strict';
import handle from '../api/records.js';
const call = async (method = 'GET', body, auth = 'Bearer demo') => {
    const res = { status(n) { this.code = n; return this; }, json(data) { return [this.code, data]; }, setHeader() { } };
    return handle({ method, body, headers: { authorization: auth } }, res);
};
test('Closed until configured, no anonymous access, and no other account', async (t) => {
    delete process.env.OWNER_UID;
    assert.equal((await call())[0], 503);
    Object.assign(process.env, { OWNER_UID: 'owner', SUPABASE_URL: 'https://example.invalid', SUPABASE_PUBLISHABLE_KEY: 'example' });
    assert.equal((await call('GET', null, ''))[0], 401);
    const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ id: 'someone-else' }));
    assert.equal((await call())[0], 401);
    assert.equal(mock.mock.callCount(), 1);
});
test('Owner can load, invalid writes fail, stale versions return a conflict', async (t) => {
    Object.assign(process.env, { OWNER_UID: 'owner', SUPABASE_URL: 'https://example.invalid', SUPABASE_PUBLISHABLE_KEY: 'example' });
    t.mock.method(globalThis, 'fetch', async (url) => Response.json(url.endsWith('/user') ? { id: 'owner' } : []));
    assert.deepEqual(await call(), [200, []]);
    assert.equal((await call('POST', { id: 'tasks', revision: 1, body: [{}] }))[0], 400);
    assert.equal((await call('POST', { id: 'tasks', revision: 1, body: [] }))[0], 409);
});
test('Duplicate task keys and impossible deadlines are rejected',async()=>{
    const {checkRecord}=await import('../api/records.js')
    const task={id:'one',name:'Call',done:false,due:'2027-02-28'}
    const save=body=>checkRecord({id:'tasks',body,revision:0})
    save([task])
    assert.throws(()=>save([task,task]))
    assert.throws(()=>save([{...task,due:'2027-02-29'}]))
})

import test from 'node:test'
import assert from 'node:assert/strict'
import handle from '../api/records.js'
Object.assign(process.env,{SUPABASE_URL:'https://example.invalid',SUPABASE_PUBLISHABLE_KEY:'test',OWNER_UID:'owner'})
const valid={access_token:'short',refresh_token:'next',user:{id:'owner'},expires_in:120}
const web={'x-hakeem-client':'web','sec-fetch-site':'same-origin'}
const request=async(body,headers=web)=>{
 const response={}
 const res={setHeader(k,v){response[k]=v},status(s){response.status=s;return this},json(data){response.data=data}}
 await handle({headers,method:body?'POST':'GET',body},res)
 return response
}
const previous={...web,cookie:'__Host-hakeem-access=old; __Host-hakeem-refresh=p.previous'}
test('Trusted browser uses protected persistent cookies, never returns raw tokens to the new client',async t=>{
 t.mock.method(globalThis,'fetch',async()=>Response.json(valid))
 for(const remember of [true,false]){
   const res=await request({login:true,email:'test@example.invalid',password:'fixture',remember})
   assert.equal(res.status,200)
   assert.equal(res['Cache-Control'],'private, no-store')
   assert.deepEqual(Object.keys(res.data).sort(),['displayName','signedIn'])
   assert.equal(res['Set-Cookie'].length,2)
   for(const cookie of res['Set-Cookie']){
     assert.match(cookie,/^__Host-.*; Path=\/; Secure; HttpOnly; SameSite=Lax/)
     assert.equal(cookie.includes('Max-Age='),remember)
   }
 }
})
test('Only the first-party app can use cookies and they cannot authorize a password setup link',async t=>{
 const outbound=t.mock.method(globalThis,'fetch',async()=>Response.json(valid))
 assert.equal((await request(undefined,{cookie:previous.cookie})).status,401)
 assert.equal((await request({restore:true},{...previous,'sec-fetch-site':'cross-site'})).status,403)
 assert.equal((await request({activate:true,password:'fixture-only'},previous)).status,401)
 assert.equal(outbound.mock.callCount(),0)
})
test('Expired access refreshes before a single write, with replacement cookies and owner identity',async t=>{
 let writes=0
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
   if(url.endsWith('/user'))return Response.json({},{status:403})
   if(url.endsWith('grant_type=refresh_token')){
     assert.equal(opts.headers.Authorization,undefined)
     assert.deepEqual(JSON.parse(opts.body),{refresh_token:'previous'})
     return Response.json(valid)
   }
   assert.equal(opts.headers.Authorization,'Bearer short')
   assert.equal(opts.method,'POST')
   writes++
   return Response.json([{id:'tasks',revision:1,body:[]}])
 })
 const r=await request({id:'tasks',revision:0,body:[]},previous)
 assert.equal(r.status,200)
 assert.match(r['Set-Cookie'][1],/p.next;/)
 assert.equal(writes,1)
})
test('Temporary failures preserve credentials, revoked credentials require a new sign-in',async t=>{
 let failure
 t.mock.method(globalThis,'fetch',async url=>Response.json({},{status:url.endsWith('/user')?401:failure}))
 for(failure of [429,500,503,400,401]){
    const r=await request({restore:true},previous)
    if([400,401].includes(failure)){
       assert.equal(r.status,401)
       assert(r['Set-Cookie'].every(c=>c.endsWith('Max-Age=0')))
    }else{
       assert.equal(r.status,503)
       assert.equal(r['Set-Cookie'],undefined)
    }
 }
})
test('A refreshed session for another user cannot read data or create a cookie',async t=>{
 const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({...valid,user:{id:'other'}}))
 const r=await request(undefined,{...web,cookie:'__Host-hakeem-refresh=p.previous'})
 assert.equal(r.status,401)
 assert.equal(mock.mock.callCount(),1)
 assert.equal(r['Set-Cookie'],undefined)
})
test('Sign out after expiry revokes only this session and clears both cookies',async t=>{
 let revoked=false
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
   if(url.endsWith('/user'))return Response.json({},{status:401})
   if(url.endsWith('grant_type=refresh_token'))return Response.json(valid)
   assert(url.endsWith('/logout?scope=local'))
   assert.equal(opts.headers.Authorization,'Bearer short')
   revoked=true
   return new Response(null,{status:204})
 })
 const r=await request({logout:true},previous)
 assert.equal(r.status,200)
 assert(revoked)
 assert(r['Set-Cookie'].every(c=>c.endsWith('Max-Age=0')))
})

import {randomBytes,createHash} from 'node:crypto'
import {checkRecord} from './validation.js'
import {rpc} from './remote.js'

const cookie='__Host-hakeem-agent'
export async function agentSession(req,res){
  const send=(status,data)=>res.status(status).json(data)
  const post=req.method==='POST'?req.body:null
  if(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')return send(403,{error:'Use Hakeem directly.'})
  const set=(secret,age)=>res.setHeader('Set-Cookie',[cookie+'='+secret+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+age])
  if(post?.startAgentBrowser===true){
    const secret=randomBytes(32).toString('hex')
    set(secret,900)
    return send(200,{challenge:createHash('sha256').update(secret).digest('hex')})
  }
  const secret=(req.headers.cookie||'').split(/;\s*/).find(k=>k.startsWith(cookie+'='))?.slice(cookie.length+1)
  const run=(op,p={})=>rpc('browser_'+op,p,{'x-hakeem-browser':secret})
  const valid=/^[a-f0-9]{64}$/.test(secret||'')
  if(post?.logout){
    set('',0)
    if(valid)await run('logout')
    return send(200,{ok:true})
  }
  if(post?.restore){
    const result=valid&&await run('session')
    return send(200,{signedIn:!!result?.signedIn,displayName:process.env.OWNER_DISPLAY_NAME||'Owner'})
  }
  if(!valid)return send(401,{error:'Start a new Hermes session.'})
  let result
  if(req.method==='GET'){
    const offset=Number(req.query?.offset||0)
    if(!Number.isSafeInteger(offset)||offset<0)return send(400,{error:'Invalid page.'})
    result=await run('page',{offset})
  }else if(post?.bridge){
    const {bridge, ...args}=post
    if(!['city','check_in','list','undo','approve','discard','queue','revoke','pair','smart','website_access'].includes(bridge))return send(403,{error:'Unavailable action.'})
    let secret
    if(bridge==='pair'){
      secret='hk_'+randomBytes(32).toString('hex')
      args.digest=createHash('sha256').update(secret).digest('hex')
    }
    if(bridge==='approve'){
      try{checkRecord({...args,id:args.target})}catch{return send(400,{error:'Review the proposed change.'})}
    }
    result=await run(bridge,args)
    if(result?.ok&&secret)result.secret=secret
  }else{
    try{checkRecord(post)}catch{return send(400,{error:'Check the record.'})}
    result=await run('save',{id:post.id,body:post.body,revision:post.revision})
  }
  if(!result)return send(401,{error:'Check the Hermes session and connection.'})
  if(result.conflict||result.duplicate)return send(409,{error:'Already processed or newer version available. Refresh before continuing.'})
  return send(200,result)
}

// Only the owner website can opt into cookie authentication. The MCP endpoint
// and invitation links use separate credentials and never inherit this session.
const accessName = '__Host-hakeem-access'
const refreshName = '__Host-hakeem-refresh'
const year = 365 * 24 * 60 * 60
const cookie = (name, value, age) =>
    name + '=' + encodeURIComponent(value) + '; Path=/; Secure; HttpOnly; SameSite=Lax' +
    (age === undefined ? '' : '; Max-Age=' + age)

function readCookie(req, name) {
    const prefix = name + '='
    const part = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(prefix))
    try { return part ? decodeURIComponent(part.slice(prefix.length)) : '' }
    catch { return '' }
}
function clear(res) {
    res.setHeader('Set-Cookie', [cookie(accessName, '', 0), cookie(refreshName, '', 0)])
}
function issue(res, data, remember) {
    if (!data.access_token || !data.refresh_token) throw Error('Incomplete session')
    // Expire the access cookie shortly before the token, even after sleep.
    const ttl = Math.max(1, Math.floor((Number(data.expires_in) || 3600) * 0.9))
    res.setHeader('Set-Cookie', [
        cookie(accessName, data.access_token, remember ? ttl : undefined),
        cookie(refreshName, (remember ? 'p.' : 's.') + data.refresh_token, remember ? year : undefined)
    ])
}

export async function authenticate(req, res, {uid, url, key}) {
    const post = req.method === 'POST' ? req.body : undefined
    const browser = req.headers['x-hakeem-client'] === 'web'
    const bearer = req.headers.authorization || ''
    const reject = (status, error) => ({status, data:{error}})
    const unavailable = () => reject(503, 'Sign-in service unavailable. Please retry in a moment.')
    const expired = () => reject(401, 'Sign in again. Your session expired.')
    const profile = {signedIn:true, displayName:process.env.OWNER_DISPLAY_NAME || 'Owner'}
    const headers = {apikey:key,'Content-Type':'application/json'}
    const call = (route, init = {}) => fetch(url + route, {...init,headers:{...headers,...init.headers}})
    const grant = (type,body) => call('/auth/v1/token?grant_type=' + type, {method:'POST', body:JSON.stringify(body)})
    if (browser && req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
        return reject(403, 'Open Hakeem directly.')
    if (post?.login === true) {
        const {email,password} = post
        if (typeof email !== 'string' || typeof password !== 'string')
            return reject(400, 'Enter your credentials.')
        const response = await grant('password',{email,password})
        if (response.status === 429 || response.status >= 500) return unavailable()
        const data = await response.json()
        if (!response.ok || data.user?.id !== uid || !data.access_token)
            return reject(401, 'Owner sign-in failed.')
        // Existing open tabs from the previous release still use bearer auth.
        if (!browser) return {status:200, data:{token:data.access_token, displayName:profile.displayName}}
        issue(res, data, post.remember === true)
        return {status:200, data:profile}
    }
    const useCookie = browser && !bearer && !post?.activate
    const logout = post?.logout === true
    const restore = post?.restore === true
    const saved = useCookie ? readCookie(req,refreshName) : ''
    const access = useCookie ? readCookie(req,accessName) : ''
    if (logout && browser) clear(res)
    if (restore && useCookie && !access && !saved) return {status:200,data:{signedIn:false}}
    if (access) headers.Authorization = 'Bearer ' + access
    else if (bearer.startsWith('Bearer ')) headers.Authorization = bearer
    let owner
    if (headers.Authorization) {
        const response = await call('/auth/v1/user')
        if (response.ok) {
            owner = await response.json()
            if (owner?.id !== uid) return expired()
        } else if (![401,403].includes(response.status)) return unavailable()
    }
    // All renewal happens before any record operation. Writes are never replayed.
    if (!owner && /^[ps]\..+/.test(saved)) {
        delete headers.Authorization
        const response = await grant('refresh_token',{refresh_token:saved.slice(2)})
        if (response.ok) {
            const data = await response.json()
            if (data.user?.id !== uid || !data.access_token || !data.refresh_token) return expired()
            owner = data.user
            headers.Authorization = 'Bearer ' + data.access_token
            if (!logout) issue(res,data,saved.startsWith('p.'))
        } else if (![400,401,403].includes(response.status)) return unavailable()
    }
    if (logout) {
        if (owner) {
            const result = await call('/auth/v1/logout?scope=local',{method:'POST'})
            if (!result.ok && ![401,403,404].includes(result.status)) return unavailable()
        }
        return {status:200,data:{ok:true}}
    }
    if (!owner) {
        if (useCookie && (access || saved)) clear(res)
        return expired()
    }
    if (restore) return {status:200,data:profile}
    if (post?.activate === true && browser) clear(res)
    return {auth:headers.Authorization,owner,call}
}

import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

const serverUrl = new URL('https://api.suno.com/mcp')
const callback = '/api/suno/callback'
const validId = id => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)
const equal = (a,b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && /^[0-9a-f]+$/.test(a) && /^[0-9a-f]+$/.test(b) && timingSafeEqual(Buffer.from(a),Buffer.from(b))
const cookieName = 'lyrics_suno_session'
const scope = 'api:v0 credits:spend library:read library:write profile:read'
const authTimeout = 10 * 60_000
const sessionTimeout = 8 * 60 * 60_000
const toolsFor = (list, name) => list.find(tool => tool.name.replaceAll('_','-') === name)

export function toolPayload(result) {
  if (result?.isError) throw Error('provider')
  if (result?.structuredContent && typeof result.structuredContent === 'object') return result.structuredContent
  for (const item of result?.content ?? []) {
    if (item.type === 'text') { try { return JSON.parse(item.text) } catch {} }
  }
  throw Error('invalid')
}
export function musicArguments(tool, draft) {
  const props = tool?.inputSchema?.properties ?? {}
  if (!props.lyrics || !props.style || !props.idempotency_key) throw Error('unsupported')
  if (typeof draft.lyrics !== 'string' || !draft.lyrics.trim() || draft.lyrics.length > 20000 ||
      typeof draft.style !== 'string' || !draft.style.trim() || draft.style.length > 1500 ||
      typeof draft.title !== 'string' || draft.title.length > 200 ||
      (draft.vocal_gender !== undefined && !['female','male'].includes(draft.vocal_gender))) throw Error('invalid')
  const args = { lyrics: draft.lyrics, style: draft.style, idempotency_key: randomUUID() }
  if (props.title) args.title = draft.title
  if (props.vocal_gender && draft.vocal_gender) args.vocal_gender = draft.vocal_gender
  if ((tool.inputSchema.required ?? []).some(key => !Object.hasOwn(args,key))) throw Error('unsupported')
  return args
}
export function clipIds(data) {
  const ids = data?.clip_ids ?? (data?.id ? [data.id] : [])
  if (!Array.isArray(ids) || !ids.length || ids.length > 12 || !ids.every(validId)) throw Error('invalid')
  return [...new Set(ids)]
}
export function clipResults(data, ids) {
  const clips = Array.isArray(data?.clips) ? data.clips : [data]
  return ids.map(id => {
    const clip = clips.find(record => record?.id === id)
    const status = clip?.status
    const url = clip?.song_url
    return { id, status: ['complete','streaming','error'].includes(status) ? status : 'pending',
      url: ['complete','streaming'].includes(status) && url === 'https://suno.com/song/' + id ? url : undefined }
  })
}
function providerFor(session, redirectUrl) {
  return {
    redirectUrl,
    clientMetadata: {
      redirect_uris: [redirectUrl], client_name: 'Lyrics Studio Local TEST',
      grant_types: ['authorization_code'], response_types: ['code'], token_endpoint_auth_method: 'none', scope,
    },
    state: () => session.state,
    clientInformation: () => session.registration,
    saveClientInformation: registration => { session.registration = registration },
    tokens: () => session.tokens,
    saveTokens: tokens => { session.tokens = tokens },
    redirectToAuthorization: url => {
      if (url.protocol !== 'https:' || url.hostname !== 'studio-api-prod.suno.com') throw Error('authorization')
      session.authorizationUrl = url.href
    },
    saveCodeVerifier: verifier => { session.verifier = verifier },
    codeVerifier: () => { if (!session.verifier) throw Error('authorization'); return session.verifier },
    saveDiscoveryState: state => { session.discovery = state },
    discoveryState: () => session.discovery,
    invalidateCredentials: reason => {
      if (reason === 'all' || reason === 'tokens') session.tokens = undefined
      if (reason === 'all' || reason === 'client') session.registration = undefined
      if (reason === 'all' || reason === 'discovery') session.discovery = undefined
      if (reason === 'all' || reason === 'verifier') session.verifier = undefined
    },
  }
}
function newClient(session, redirectUrl) {
  const transport = new StreamableHTTPClientTransport(serverUrl, {
    authProvider: providerFor(session, redirectUrl),
    reconnectionOptions: { maxRetries: 0, initialReconnectionDelay: 1000, maxReconnectionDelay: 1000, reconnectionDelayGrowFactor: 1 },
  })
  return { transport, client: new Client({ name:'Lyrics Studio',version:'0.3-test' }) }
}
async function closeSession(session) { try { await session?.client?.close() } catch {} }
async function discover(session, redirectUrl) {
  await closeSession(session)
  const {client,transport} = newClient(session, redirectUrl)
  session.client = client
  session.transport = transport
  await client.connect(transport, { timeout: 30000 })
  const list = await client.listTools()
  session.tools = list.tools
  session.authorizationUrl = undefined
}
function stateOf(session) {
  const create = toolsFor(session?.tools ?? [], 'audio-create')
  const wait = toolsFor(session?.tools ?? [], 'audio-wait')
  const props = create?.inputSchema?.properties ?? {}
  const waitProps = wait?.inputSchema?.properties ?? {}
  return { connected: Boolean(session?.tokens && session?.tools), ready: Boolean(session?.tokens && props.lyrics && props.style && props.idempotency_key && waitProps.ids),
    authorizationUrl: session?.authorizationUrl, busy: Boolean(session?.busy), hasJob: Boolean(session?.ids?.length),
    uncertain: Boolean(session?.uncertain), error: session?.error }
}
export function sunoMiddleware() {
  const sessions = new Map()
  function configure(server) {
    server.middlewares.use('/api/suno', async (req,res) => {
      const host = '127.0.0.1:' + req.socket.localPort
      const url = new URL(req.url ?? '/', 'http://' + host)
      const respond = (status, body) => {
        res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'})
        res.end(JSON.stringify(body))
      }
      const callbackPage = (ok) => {
        res.writeHead(ok ? 200 : 400, {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
          'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",'Referrer-Policy':'no-referrer'})
        res.end('<!doctype html><html lang="uk"><meta charset="utf-8"><title>Lyrics Studio</title><h1>' +
          (ok ? 'Suno підключено' : 'Не вдалося підключити Suno') + '</h1><p>Закрийте цю вкладку та перевірте стан у Lyrics Studio.</p></html>')
      }
      if (req.headers.host !== host) return respond(403,{error:'origin'})
      const cookie = (req.headers.cookie ?? '').split(';').map(v=>v.trim()).find(v=>v.startsWith(cookieName+'='))?.split('=')[1]
      for (const [id,s] of sessions) if (Date.now() - s.touched > sessionTimeout && !s.busy) { sessions.delete(id); void closeSession(s) }
      let session = sessions.get(cookie)
      const redirectUrl = 'http://' + host + callback
      if (url.pathname === '/callback') {
        const state = url.searchParams.get('state')
        const code = url.searchParams.get('code')
        if (req.method !== 'GET' || !session || !equal(state,session.state) || Date.now()-session.started > authTimeout ||
            !code || session.busy || !session.verifier) return callbackPage(false)
        session.state = undefined
        session.busy = true
        session.touched = Date.now()
        try {
          await session.transport.finishAuth(code)
          await discover(session, redirectUrl)
          return callbackPage(true)
        } catch { session.error='authorization'; session.tokens=undefined; return callbackPage(false) }
        finally { session.busy=false; session.verifier=undefined; session.authorizationUrl=undefined }
      }
      if (req.method !== 'POST' || req.headers.origin !== 'http://'+host ||
          req.headers['sec-fetch-site'] !== 'same-origin' || req.headers['content-type'] !== 'application/json') return respond(403,{error:'origin'})
      try {
        if (url.pathname === '/start') {
          if (session?.busy) return respond(409,{error:'busy'})
          if (sessions.size >= 8 && !session) return respond(429,{error:'sessions'})
          if (session) { await closeSession(session); sessions.delete(cookie) }
          const id = randomBytes(32).toString('hex')
          session = { state:randomBytes(32).toString('hex'), started:Date.now(), touched:Date.now(), busy:true }
          sessions.set(id,session)
          res.setHeader('Set-Cookie', cookieName+'='+id+'; HttpOnly; SameSite=Lax; Path=/api/suno')
          try { await discover(session,redirectUrl) } catch { if (!session.authorizationUrl) session.error='authorization' }
          finally { session.busy=false }
          return respond(200,stateOf(session))
        }
        if (url.pathname === '/status') return respond(200,stateOf(session))
        if (!session) return respond(401,{error:'auth'})
        session.touched=Date.now()
        if (url.pathname === '/disconnect') {
          if (session.busy) return respond(409,{error:'busy'})
          await closeSession(session); sessions.delete(cookie)
          res.setHeader('Set-Cookie', cookieName+'=; HttpOnly; SameSite=Lax; Path=/api/suno; Max-Age=0')
          return respond(200,{connected:false,ready:false})
        }
        if (!session.tokens || !session.tools) return respond(401,{error:'auth'})
        if (session.busy) return respond(409,{error:'busy'})
        if (url.pathname === '/generate') {
          if (session.ids?.length || session.uncertain) return respond(409,{error:'pending'})
          const chunks=[];let size=0
          for await (const chunk of req) { size+=chunk.length;if(size>65536) return respond(413,{error:'size'});chunks.push(chunk) }
          const payload=JSON.parse(Buffer.concat(chunks).toString('utf8'))
          if (payload.confirm !== true) return respond(400,{error:'confirmation'})
          const tool=toolsFor(session.tools,'audio-create')
          const wait=toolsFor(session.tools,'audio-wait')
          if (!wait?.inputSchema?.properties?.ids) return respond(409,{error:'unsupported'})
          const args=musicArguments(tool,payload)
          session.busy=true
          session.uncertain=true
          try {
            const result=await session.client.callTool({name:tool.name,arguments:args},undefined,{timeout:60000})
            session.ids=clipIds(toolPayload(result))
            session.uncertain=false
            return respond(200,{ids:session.ids})
          } catch { return respond(502,{error:'uncertain'}) }
          finally { session.busy=false }
        }
        if (url.pathname === '/wait') {
          if (!session.ids?.length) return respond(409,{error:'no-job'})
          const tool=toolsFor(session.tools,'audio-wait')
          session.busy=true
          try {
            const result=await session.client.callTool({name:tool.name,arguments:{ids:session.ids}},undefined,{timeout:65000})
            const clips=clipResults(toolPayload(result),session.ids)
            if(clips.every(clip=>['complete','streaming','error'].includes(clip.status))) session.ids=undefined
            return respond(200,{clips})
          } catch { return respond(502,{error:'wait'}) }
          finally { session.busy=false }
        }
        return respond(404,{error:'route'})
      } catch(error) { return respond(400,{error:['unsupported','invalid'].includes(error.message)?error.message:'request'}) }
    })
  }
  return { name:'lyrics-suno-local-test', configureServer:configure, configurePreviewServer:configure }
}

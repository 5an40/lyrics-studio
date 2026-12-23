import { useEffect, useState } from 'react'
import { AudioLines, Copy, ExternalLink } from 'lucide-react'
import { musicPrompt, musicRequest, sunoSongUrl, type Voice } from './music'
import { type Draft, type MusicResult } from './storage'
import { uk as t } from './uk'
type Connection = { connected?: boolean; ready?: boolean; authorizationUrl?: string; hasJob?: boolean; uncertain?: boolean; error?: string }
type Clip = { id: string; status: string; url?: string }
type Job = { draft: Draft; style: string; voice: Voice }

async function call<T>(action: string, payload: object = {}): Promise<T> {
  const res = await fetch('/api/suno/'+action, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload) })
  const data = await res.json()
  if (!res.ok) throw Error(typeof data.error === 'string' ? data.error : 'connection')
  return data as T
}
const direct = ['codex','studio-local'].includes(import.meta.env.MODE)
export function MusicPanel({draft, records, save, notify, restore}: {
  draft: Draft; records: MusicResult[]; save:(record:MusicResult)=>void; notify:(message:string)=>void; restore:(draft:Draft)=>void
}) {
  const [style,setStyle] = useState('')
  const [voice,setVoice] = useState<Voice>('auto')
  const [url,setUrl] = useState('')
  const [connection,setConnection] = useState<Connection>({})
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [clips,setClips] = useState<Clip[]>([])
  const [job,setJob] = useState<Job|null>(() => {
    try { return JSON.parse(sessionStorage.getItem('lyrics-studio.suno-job') ?? 'null') }
    catch { return null }
  })
  const ready = Boolean(draft.text.trim() && style.trim())
  function addResult(link: string, snapshot: Job) {
    const result = sunoSongUrl(link)
    if (!result) { setError(t.musicInvalid); return }
    save({id:crypto.randomUUID(),date:new Date().toISOString(),draft:{...snapshot.draft},style:snapshot.style,voice:snapshot.voice,url:result})
    setUrl('')
    notify(t.musicSaved)
  }
  async function refresh() {
    if (!direct) return
    try { setConnection(await call<Connection>('status')) }
    catch { setError(t.sunoAuthError) }
  }
  useEffect(() => { if (direct) void refresh() }, [])
  async function action(name: 'start'|'disconnect') {
    if (busy) return
    setBusy(true);setError('')
    try { setConnection(await call<Connection>(name)) }
    catch { setError(t.sunoAuthError) }
    finally { setBusy(false) }
  }
  async function copy(value: string) {
    try { await navigator.clipboard.writeText(value); notify(t.musicCopied) }
    catch { setError(t.copyError) }
  }
  async function generate() {
    if (busy || !ready || !connection.ready || !window.confirm(t.sunoConfirm)) return
    const current = {draft:{...draft},style,voice}
    setBusy(true);setError('');setClips([]);setJob(current)
    try {
      sessionStorage.setItem('lyrics-studio.suno-job',JSON.stringify(current))
      await call('generate',{...musicRequest(draft,style,voice),confirm:true})
      setConnection(previous=>({...previous,hasJob:true}))
    } catch { setError(t.sonosUnknown); await refresh() }
    finally { setBusy(false) }
  }
  async function check() {
    if (busy) return
    setBusy(true);setError('')
    try {
      const result = await call<{clips:Clip[]}>('wait')
      setClips(result.clips)
      if (job) for (const clip of result.clips) if (clip.url) addResult(clip.url,job)
      if (result.clips.every(clip=>clip.status!=='pending')) {
        setJob(null)
        try { sessionStorage.removeItem('lyrics-studio.suno-job') } catch {}
      }
      await refresh()
    } catch { setError(t.sonosUnknown) }
    finally { setBusy(false) }
  }
  return <section className="panel music-panel" id="music" aria-labelledby="music-heading">
    <div className="panel-heading"><span className="tile"><AudioLines size={20}/></span><div><h2 id="music-heading">{t.music} · Suno</h2><p className="muted">{direct?t.directSuno:t.manualMode}</p></div></div>
    <div className="music-grid">
      <div className="review">
        <label>{t.style}<textarea rows={3} value={style} onChange={e=>setStyle(e.target.value)} placeholder="Енергійний поп-рок, виразний вокал, іспанська гітара"/></label>
        <label>{t.voice}<select aria-label={t.voice} value={voice} onChange={e=>setVoice(e.target.value as Voice)}><option value="auto">{t.voiceAuto}</option><option value="female">{t.female}</option><option value="male">{t.male}</option></select></label>
        {direct && <div className="direct-status">
          <p><strong>{connection.connected?t.sunoConnected:t.missingAuth}</strong> {connection.connected&&!connection.ready&&' · ручний режим'}</p>
          <p className="muted">{t.sunoDirectHelp}</p>
          <div className="section-actions">
            {!connection.connected && <button disabled={busy} onClick={()=>void action('start')}>{t.connectSuno}</button>}
            {connection.connected && <button disabled={busy||connection.hasJob} onClick={()=>void action('disconnect')}>{t.disconnectSuno}</button>}
            <button disabled={busy} onClick={()=>void refresh()}>{t.sunoRefresh}</button>
          </div>
          {connection.authorizationUrl && <a className="link-button primary" href={connection.authorizationUrl} target="_blank" rel="noreferrer">{t.sunoWindow}<ExternalLink size={14}/></a>}
          {connection.ready && <button className="primary" disabled={!ready||busy||connection.hasJob||connection.uncertain} onClick={()=>void generate()}>{t.sunoGenerate}</button>}
          {connection.hasJob && <button disabled={busy} onClick={()=>void check()}>{busy?t.sunoGenerating:t.sunoRefresh}</button>}
          {connection.uncertain && <p className="warning">{t.sonosUnknown}</p>}
          {connection.error && <p className="warning">{t.sunoAuthError}</p>}
          {clips.map(clip=><p key={clip.id}>{clip.url?<a href={sunoSongUrl(clip.url)??undefined} target="_blank" rel="noreferrer">{t.openSuno}</a>:clip.status}</p>)}
        </div>}
        <p className="muted">{t.musicHelp}</p>
        <div className="section-actions">
          <button disabled={!ready} onClick={()=>void copy(musicPrompt(draft,style,voice))}><Copy size={14}/>{t.copyMusic}</button>
          <button disabled={!draft.text.trim()} onClick={()=>void copy(draft.text)}>{t.copyLyrics}</button>
          <button disabled={!style.trim()} onClick={()=>void copy(style)}>{t.copyStyle}</button>
          <a className="link-button" href="https://suno.com/create" target="_blank" rel="noreferrer">{t.openSuno}<ExternalLink size={14}/></a>
          <a href="https://suno.com/mcp" target="_blank" rel="noreferrer">{t.sunoHelp}</a>
        </div>
        {ready && <label>{t.musicTask}<textarea readOnly value={musicPrompt(draft,style,voice)} rows={3}/></label>}
        <label>{t.musicUrl}<input value={url} onChange={e=>{setUrl(e.target.value);setError('')}} placeholder="https://suno.com/song/…"/></label>
        <button disabled={!draft.text.trim()||!url.trim()} onClick={()=>{setError('');addResult(url,{draft,style,voice})}}>{t.saveMusic}</button>
        {error && <p className="warning" role="alert">{error}</p>}
      </div>
      <div>
        <h3>{t.results}</h3>
        {!records.length && <p className="muted">{t.noMusic}</p>}
        {records.map(record=>{
          const href=sunoSongUrl(record.url)
          if(!href)return null
          return <div key={record.id} className="finding-row"><div><strong>{record.draft.title||t.untitled}</strong><small>{record.style||'Suno'} · {new Date(record.date).toLocaleDateString('uk-UA')}</small><a href={href} target="_blank" rel="noreferrer">{t.openSuno}</a></div><button onClick={()=>restore(record.draft)}>{t.restore}</button></div>
        })}
      </div>
    </div>
  </section>
}

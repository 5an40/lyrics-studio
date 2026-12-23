/// <reference types="vite/client" />
import { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Activity, ArrowDownToLine, ArrowUpFromLine, AudioLines, Check, ChevronDown, Clock3, Copy, FileText, Info, ListMusic, Moon, Plus, Repeat2, Sparkles, Sun } from 'lucide-react'
import { analyze } from './analysis'
import { buildPrompt, categories, criteria, parseReview } from './review'
import { loadStudio, loadWorkspace, saveWorkspace, freshStudio, hasDraft, snapshot, sameDraft, type Draft } from './storage'
import { aiProviders } from './music'
import { MusicPanel } from './MusicPanel'
import { uk as t } from './uk'
import './style.css'

const browserFirst = import.meta.env.MODE === 'browser-first'
const storageKey = browserFirst ? 'lyrics-studio.browser-first.v1' : undefined

function App() {
  const [studio, setStudio] = useState(() => {
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    return loadWorkspace(localStorage, sessionStorage, storageKey, navigation?.type === 'reload' || navigation?.type === 'back_forward')
  })
  const last = loadStudio(localStorage, storageKey).draft
  const [provider,setProvider] = useState(() => {
    try { return aiProviders.find(p=>p.id===localStorage.getItem((storageKey??'lyrics-studio.v1')+'.ai'))?.id ?? 'chatgpt' }
    catch { return 'chatgpt' }
  })
  const selectedProvider = aiProviders.find(p=>p.id===provider) ?? aiProviders[0]
  const [saved, setSaved] = useState(true)
  const [message, setMessage] = useState('')
  const [mode, setMode] = useState<'local' | 'ai'>('local')
  const [view, setView] = useState<'byLine' | 'rhythm' | 'repeat' | 'vocal'>('byLine')
  const [json, setJson] = useState('')
  const [reviewError, setReviewError] = useState('')
  const [reviewing, setReviewing] = useState(false)
  const editor = useRef<HTMLTextAreaElement>(null)
  const gutter = useRef<HTMLDivElement>(null)
  const promptBox = useRef<HTMLTextAreaElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const history = useRef<HTMLDialogElement>(null)
  const { draft, original, revisions, theme, review } = studio
  const result = useMemo(() => analyze(draft.text, draft.language), [draft.text, draft.language])
  const counts = result.sections.flatMap(section => section.lines).map(line => line.count)
  const range = result.sections.reduce(({ min, max }, section) => ({
    min: Math.min(min, section.min), max: Math.max(max, section.max),
  }), { min: Infinity, max: 0 })
  const prompt = useMemo(() => mode === 'ai' ? buildPrompt(draft.text, draft.language) : '', [mode, draft.text, draft.language])
  const physicalLines = draft.text.split(/\r\n?|\n/)
  const currentReview = review?.source === draft.text && review.language === draft.language

  useEffect(() => {
    try {
      saveWorkspace(localStorage, sessionStorage, studio, storageKey)
      setSaved(true)
    } catch {
      setSaved(false)
    }
    document.documentElement.dataset.theme = studio.theme
  }, [studio])

  function update(patch: Partial<Draft>) {
    setStudio(state => ({ ...state, draft: { ...state.draft, ...patch } }))
  }

  function focusLine(number: number) {
    const element = editor.current
    if (!element) return
    const start = physicalLines.slice(0, number - 1).reduce((sum, line) => sum + line.length + 1, 0)
    element.focus()
    element.setSelectionRange(start, start + physicalLines[number - 1].length)
    const height = parseFloat(getComputedStyle(element).lineHeight)
    if (start === 0 || (number - 1) * height < element.scrollTop ||
        number * height > element.scrollTop + element.clientHeight - 24) {
      element.scrollTop = Math.max(0, (number - 3) * height)
      if (gutter.current) gutter.current.scrollTop = element.scrollTop
    }
  }

  function addSection(kind: 'verse' | 'chorus') {
    const separator = draft.text.endsWith('\n\n') ? '' : draft.text.endsWith('\n') ? '\n' : '\n\n'
    const number = result.sections.filter(section => section.kind === 'verse').length + 1
    update({ text: (draft.text ? draft.text + separator : '') + '[' + t[kind] + (kind === 'verse' ? ' ' + number : '') + ']\n' })
    requestAnimationFrame(() => {
      const element = editor.current
      if (!element) return
      element.focus()
      element.setSelectionRange(element.value.length, element.value.length)
      element.scrollTop = element.scrollHeight
      if (gutter.current) gutter.current.scrollTop = element.scrollTop
    })
  }

  async function importFile(input: File) {
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await input.arrayBuffer()).replace(/\r\n?/g, '\n')
      setStudio(state => {
        const nextDraft = { ...state.draft, title: input.name.replace(/\.txt$/i, ''), text }
        const archive = hasDraft(state.draft) ? [snapshot(state.draft)] : []
        if (state.original && !sameDraft(state.original, state.draft)) archive.push(snapshot(state.original))
        return { ...state, original: nextDraft, draft: nextDraft, review: null,
          revisions: [...archive, ...state.revisions] }
      })
      setJson('')
      setReviewError('')
      setMessage(t.imported)
    } catch {
      setMessage(t.fileError)
    }
  }

  function exportFile() {
    const url = URL.createObjectURL(new Blob([draft.text], { type: 'text/plain;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = (draft.title.trim() || t.untitled) + '.txt'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function restore(version: Draft) {
    const { title, text, language } = version
    setStudio(state => ({ ...state, draft: { title, text, language }, revisions: [...(hasDraft(state.draft) && !sameDraft(state.draft,version) ? [snapshot(state.draft)] : []), ...state.revisions] }))
    history.current?.close()
    setMessage(t.restored)
  }

  function importReview() {
    try {
      const data = parseReview(json, draft.text, draft.language)
      setStudio(state => ({ ...state, review: { source: draft.text, language: draft.language, data } }))
      setReviewError('')
      setMessage(t.reviewImported)
    } catch (error) {
      setReviewError(error instanceof Error && error.message === 'line' ? t.reviewMismatch : t.reviewInvalid)
    }
  }

  async function requestReview() {
    if (reviewing) return
    const { text, language } = draft
    setReviewing(true)
    setReviewError('')
    setMessage('')
    try {
      const response = await fetch('/api/codex-review', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, language }),
      })
      const payload = await response.json()
      if (!response.ok) {
        const code = String(payload.error)
        setReviewError(Object.hasOwn(t.codexErrors, code) ? t.codexErrors[code as keyof typeof t.codexErrors] : t.codexErrors.connection)
        return
      }
      const data = parseReview(JSON.stringify(payload.review), text, language)
      setStudio(state => ({ ...state, review: { source: text, language, data } }))
      setMessage(t.codexComplete)
    } catch (error) {
      setReviewError(error instanceof TypeError ? t.codexErrors.connection : t.codexErrors.invalid)
    } finally {
      setReviewing(false)
    }
  }

  const views = [{ id: 'byLine', icon: ListMusic }, { id: 'rhythm', icon: Activity },
    { id: 'repeat', icon: Repeat2 }, { id: 'vocal', icon: AudioLines }] as const

  return <>
    <header className="top">
      <div className="top-inner">
        <div className="identity"><span className="brand-icon"><AudioLines size={22}/></span>
          <div><strong>Lyrics Studio</strong><small>{t.subtitle}</small></div>
        </div>
        <nav className="tools" aria-label={t.editor}>
          <button onClick={() => file.current?.click()} title={t.import} aria-label={t.import}><ArrowUpFromLine size={16}/><span>{t.import}</span></button>
          <button onClick={exportFile} title={t.export} aria-label={t.export}><ArrowDownToLine size={16}/><span>{t.export}</span></button>
          <button onClick={() => history.current?.showModal()} title={t.history} aria-label={t.history}><Clock3 size={16}/><span>{t.history}</span></button>
          <button className="theme" onClick={() => setStudio(state => ({ ...state, theme: theme === 'light' ? 'dark' : 'light' }))}
            aria-label={theme === 'light' ? t.dark : t.light} title={theme === 'light' ? t.dark : t.light}>{theme === 'light' ? <Moon size={17}/> : <Sun size={17}/>}</button>
          <input ref={file} type="file" accept=".txt,text/plain" hidden onChange={event => {
            const input = event.target.files?.[0]
            if (input) void importFile(input)
            event.target.value = ''
          }}/>
        </nav>
      </div>
    </header>

    <main>
      <div className="page-heading"><div><p className="eyebrow">{t.intro}</p><h1>{draft.title.trim() || t.untitled}</h1></div>
        <span className={'save-state' + (saved ? '' : ' warning')} role="status">{saved && <Check size={15}/>} {saved ? t.saved : t.failed}</span>
      </div>
      <div className="session-actions">
        <button onClick={()=>{setStudio(state=>freshStudio(state));setJson('');setReviewError('');setMode('local')}}><Plus size={15}/>{t.newSong}</button>
        {!hasDraft(draft)&&hasDraft(last)&&<button onClick={()=>restore(last)}>{t.resumeLast}</button>}
      </div>
      <div className="provider-bar" aria-label={t.services}>
        <div><strong>{t.textProvider}</strong><small>{t.manualMode}{import.meta.env.MODE === 'codex'?' · Codex': ''}</small></div>
        <select aria-label={t.textProvider} value={provider} onChange={e=>{
          const id=e.target.value as typeof provider;setProvider(id)
          try{localStorage.setItem((storageKey??'lyrics-studio.v1')+'.ai',id)}catch{}
        }}>{aiProviders.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select>
        <a className="link-button" href={selectedProvider.url} target="_blank" rel="noreferrer">{t.openProvider}</a>
        <button onClick={()=>setMode('ai')}>{t.prepareReview}</button>
        <a className="link-button" href="#music">{t.musicProvider}: Suno</a>
      </div>
      <div className="workspace">
        <section className="panel editor-panel" aria-labelledby="editor-heading">
          <div className="panel-heading"><span className="tile"><FileText size={20}/></span><h2 id="editor-heading">{t.editor}</h2></div>
          <div className="editor-controls">
            <label className="name-field">{t.title}<input value={draft.title} onChange={event => update({ title: event.target.value })}/></label>
            <label>{t.language}<span className="select"><select value={draft.language} onChange={event => update({ language: event.target.value === 'ru' ? 'ru' : 'uk' })}><option value="uk">{t.uk}</option><option value="ru">{t.ru}</option></select><ChevronDown size={15}/></span></label>
          </div>
          <div className="editor-frame">
            <div className="gutter" ref={gutter} aria-hidden="true">{physicalLines.map((_, index) => <div key={index}>{index + 1}</div>)}</div>
            <textarea ref={editor} aria-label={t.lyrics} lang={draft.language} wrap="off" spellCheck={false} value={draft.text}
              onScroll={event => { if (gutter.current) gutter.current.scrollTop = event.currentTarget.scrollTop }}
              onChange={event => update({ text: event.target.value })}/>
          </div>
          <div className="section-actions">
            <button onClick={() => addSection('verse')} title={t.addVerse}><Plus size={15}/>{t.verse}</button>
            <button onClick={() => addSection('chorus')} title={t.addChorus}><Plus size={15}/>{t.chorus}</button>
          </div>
          <p className="muted editor-guide">{t.guide}</p>
        </section>

        <section className="panel analysis-panel" aria-labelledby="analysis-heading">
          <div className="panel-heading"><span className="tile"><Activity size={20}/></span><h2 id="analysis-heading">{t.analysis}</h2></div>
          <div className="mode" aria-label={t.analysis}>
            <button aria-pressed={mode === 'local'} onClick={() => setMode('local')}><Activity size={15}/>{t.local}</button>
            <button aria-pressed={mode === 'ai'} onClick={() => setMode('ai')}><Sparkles size={15}/>{t.ai}</button>
          </div>
          {mode === 'local' ? <>
            <div className="stats">
              <div><strong>{counts.length}</strong><span>{t.lines}</span></div>
              <div><strong>{result.sections.length}</strong><span>{t.sections}</span></div>
              <div><strong>{counts.length ? range.min === range.max ? range.min : range.min + '–' + range.max : '—'}</strong><span>{t.range}</span></div>
            </div>
            <div className="views">{views.map(({ id, icon: Icon }) => <button key={id} aria-pressed={view === id} onClick={() => setView(id)}><Icon size={15}/>{t[id]}</button>)}</div>
            <div className="results">
              {!counts.length ? <p className="muted">{t.empty}</p> : <>
                {view === 'byLine' && result.sections.map((section, index) => <div className="stanza" key={index}>
                  <h3>{section.title || t[section.kind] + ' ' + (index + 1)}</h3>
                  {section.lines.map(line => <button className="line" key={line.number} onClick={() => focusLine(line.number)} title={line.text}>
                    <span className="line-number">{line.number}</span><span className="line-text">{line.text}</span><span className="pill" aria-label={t.count + ' ' + line.count}>{line.count}</span>
                  </button>)}
                </div>)}
                {view === 'rhythm' && <><p className="muted">{t.rhythmHelp}</p>{result.sections.map((section, index) => <div className="stanza rhythm" key={index}>
                  <h3>{section.title || t.other + ' ' + (index + 1)}</h3><small>{t.spread} · {section.spread}</small>
                  {section.lines.map(line => <button className="line" key={line.number} onClick={() => focusLine(line.number)}>
                    <span className="line-number">{line.number}</span><meter min={0} max={section.max || 1} value={line.count} aria-label={t.line + ' ' + line.number}/><span className="pill">{line.count}</span>
                  </button>)}
                </div>)}</>}
                {view === 'repeat' && <><p className="muted">{result.repeats.length ? t.repeatHelp : t.noRepeat}</p>
                  {result.repeats.map(item => <div className="finding-row" key={item.word}><strong>{item.word} <span className="muted">×{item.count}</span></strong><div>{item.lines.map(line => <button key={line} onClick={() => focusLine(line)}>{t.line} {line}</button>)}</div></div>)}</>}
                {view === 'vocal' && <><p className="muted">{result.vocal.length ? t.vocalHelp : t.noVocal}</p>
                  {result.vocal.map((item, index) => <div className="finding-row" key={index}><div><strong>{item.word}</strong><small>{item.cluster ? t.group + ' · ' + item.cluster : t.longWord}</small></div><button onClick={() => focusLine(item.line)}>{t.line} {item.line}</button></div>)}</>}
              </>}
            </div>
            <div className="info"><Info size={17}/><p>{t.note}</p></div>
          </> : <div className="review">
            {import.meta.env.MODE === 'codex' && <>
              <button className="primary" disabled={reviewing || !counts.length} onClick={requestReview}>
                {reviewing ? t.codexRunning : t.codexReview}
              </button>
              <p className="muted">{t.codexNotice}</p>
            </>}
            {browserFirst && <p className="muted">{t.browserReview}</p>}
            <p className="muted">{t.aiHelp}</p><a className="link-button" href={selectedProvider.url} target="_blank" rel="noreferrer">{t.openProvider}: {selectedProvider.title}</a>
            <label>{t.prompt}<textarea ref={promptBox} rows={4} readOnly value={prompt}/></label>
            <button disabled={!counts.length} onClick={async () => {
              try { await navigator.clipboard.writeText(prompt); setMessage(t.copied) }
              catch { promptBox.current?.select(); setMessage(t.copyError) }
            }}><Copy size={15}/>{t.copy}</button>
            <label>{t.response}<textarea rows={4} value={json} onChange={event => { setJson(event.target.value); setReviewError('') }} placeholder={'{"version":1,"findings":[]}'} /></label>
            <button className="primary" disabled={reviewing || !json.trim() || !counts.length} onClick={importReview}>{t.importReview}</button>
            {reviewError && <p className="warning" role="alert">{reviewError}</p>}
            {review && (currentReview ? <div className="findings">
              {!review.data.findings.length && <p className="muted">{t.noFindings}</p>}
              {Object.entries(categories).map(([id, category]) => {
                const findings = review.data.findings.filter(item => item.category === id)
                return findings.length > 0 && <section key={id}><h3>{category}</h3>{findings.map((item, index) => <article key={index}>
                  <button onClick={() => focusLine(item.line)}>{t.line} {item.line}</button> <small>{criteria[item.criterion]}</small>
                  <blockquote>{item.quote}</blockquote><p>{item.comment}</p>
                  {item.suggestion && <p><strong>{t.suggestion}:</strong> {item.suggestion}</p>}
                </article>)}</section>
              })}
            </div> : <p className="info">{t.stale}</p>)}
          </div>}
        </section>
      </div>
      <MusicPanel draft={draft} records={studio.musicResults} notify={setMessage} restore={restore}
        save={record=>setStudio(state=>({...state,musicResults:state.musicResults.some(old=>old.url===record.url)?state.musicResults:[record,...state.musicResults]}))}/>
      <footer><AudioLines size={15}/> Lyrics Studio <span>v0.3 TEST</span></footer>
    </main>
    <div role="status" className={message ? 'notice' : ''}>{message && <>{message}<button onClick={() => setMessage('')} aria-label={t.close}>×</button></>}</div>
    <dialog ref={history} aria-labelledby="history-title">
      <div className="dialog-heading"><h2 id="history-title">{t.history}</h2><form method="dialog"><button>{t.close}</button></form></div>
      <p className="muted">{t.historyHelp}</p>
      <div className="section-actions">
        <button disabled={Boolean(original)||!hasDraft(draft)} onClick={() => {
          setStudio(state => ({ ...state, original: state.draft }))
          history.current?.close()
          setMessage(t.originalSaved)
        }}>{t.saveOriginal}</button>
        <button className="primary" disabled={!hasDraft(draft)} onClick={() => {
          setStudio(state => ({ ...state, revisions: [snapshot(state.draft), ...state.revisions] }))
          history.current?.close()
          setMessage(t.revisionSaved)
        }}>{t.saveRevision}</button>
      </div>
      {original && <div className="finding-row"><div><strong>{t.original}</strong><small>{original.title || t.untitled}</small></div><button onClick={() => restore(original)}>{t.restore}</button></div>}
      {!revisions.length && <p className="muted">{t.noRevisions}</p>}
      {revisions.map(version => <div className="finding-row" key={version.id}><div><strong>{version.title || t.untitled}</strong><small>{new Date(version.date).toLocaleString('uk-UA')}</small></div><button onClick={() => restore(version)}>{t.restore}</button></div>)}
    </dialog>
  </>
}

createRoot(document.getElementById('root')!).render(<App/>)

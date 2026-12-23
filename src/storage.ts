import type { Language } from './analysis'
import type { Review } from './review'

export interface Draft { title: string; text: string; language: Language }
export interface Revision extends Draft { id: string; date: string }
export interface MusicResult { id: string; date: string; draft: Draft; style: string; voice: string; url: string }
export interface Studio {
  draft: Draft
  original: Draft | null
  revisions: Revision[]
  theme: 'light' | 'dark'
  review: { source: string; language: Language; data: Review } | null
  musicResults: MusicResult[]
}
export const defaultKey = 'lyrics-studio.v1'
export const emptyDraft: Draft = { title: '', text: '', language: 'uk' }
export const initial: Studio = {
  draft: emptyDraft, original: null, revisions: [], theme: 'light', review: null, musicResults: [],
}
export const hasDraft = (draft: Draft) => Boolean(draft.title.trim() || draft.text.trim())
export const sameDraft = (a: Draft, b: Draft) => a.text === b.text && a.title === b.title && a.language === b.language
export function snapshot(draft: Draft): Revision {
  const id = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
  return { ...draft, id, date: new Date().toISOString() }
}
export function loadStudio(store: Pick<Storage, 'getItem'>, storageKey = defaultKey): Studio {
  try {
    const raw = store.getItem(storageKey)
    if (!raw) return { ...initial }
    const value = JSON.parse(raw)
    if (!value.draft || typeof value.draft.text !== 'string' ||
        typeof value.draft.title !== 'string' || !['uk', 'ru'].includes(value.draft.language) ||
        !Array.isArray(value.revisions)) return { ...initial }
    return { ...initial, ...value, musicResults: Array.isArray(value.musicResults) ? value.musicResults : [] }
  } catch { return { ...initial } }
}
export function saveStudio(store: Pick<Storage, 'setItem'>, studio: Studio, storageKey = defaultKey) {
  store.setItem(storageKey, JSON.stringify(studio))
}
function unique<T extends {id: string}>(records: T[]): T[] {
  return [...new Map(records.map(item => [item.id, item])).values()]
}
export function freshStudio(studio: Studio): Studio {
  const revisions = [...studio.revisions]
  for (const draft of [studio.original, studio.draft]) {
    if (draft && hasDraft(draft) && !revisions.some(other => sameDraft(draft, other))) revisions.unshift(snapshot(draft))
  }
  return { ...studio, draft: { ...emptyDraft, language: studio.draft.language }, original: null, review: null, revisions }
}
type Store = Pick<Storage, 'getItem' | 'setItem'>
export function loadWorkspace(local: Store, session: Store, key = defaultKey, resumeTab = false): Studio {
  const persisted = loadStudio(local, key)
  if (resumeTab && session.getItem(key + '.tab')) {
    const active = loadStudio(session, key + '.tab')
    return { ...active, revisions: unique([...active.revisions, ...persisted.revisions]),
      musicResults: unique([...active.musicResults, ...persisted.musicResults]) }
  }
  return freshStudio(persisted)
}
export function saveWorkspace(local: Store, session: Store, active: Studio, key = defaultKey) {
  saveStudio(session, active, key + '.tab')
  const previous = loadStudio(local, key)
  const persisted = hasDraft(active.draft) ? active : previous
  saveStudio(local, { ...persisted, theme: active.theme,
    revisions: unique([...active.revisions, ...previous.revisions]),
    musicResults: unique([...active.musicResults, ...previous.musicResults]) }, key)
}

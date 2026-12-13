import type { Language } from './analysis'
import type { Review } from './review'
import { demo } from './uk'

export interface Draft { title: string; text: string; language: Language }
export interface Revision extends Draft { id: string; date: string }
export interface Studio {
  draft: Draft
  original: Draft | null
  revisions: Revision[]
  theme: 'light' | 'dark'
  review: { source: string; language: Language; data: Review } | null
}

const key = 'lyrics-studio.v1'
export const initial: Studio = {
  draft: { title: 'Поки світло не згасло', text: demo, language: 'uk' },
  original: null, revisions: [], theme: 'light', review: null,
}

export function loadStudio(store: Pick<Storage, 'getItem'>, storageKey = key): Studio {
  try {
    const raw = store.getItem(storageKey)
    if (!raw) return initial
    const value = JSON.parse(raw)
    if (!value.draft || typeof value.draft.text !== 'string' ||
        typeof value.draft.title !== 'string' || !['uk', 'ru'].includes(value.draft.language) ||
        !Array.isArray(value.revisions)) return initial
    return { ...initial, ...value }
  } catch {
    return initial
  }
}

export function saveStudio(store: Pick<Storage, 'setItem'>, studio: Studio, storageKey = key) {
  store.setItem(storageKey, JSON.stringify(studio))
}

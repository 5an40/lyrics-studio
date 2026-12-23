import type { Draft } from './storage'
export const aiProviders = [
  { id: 'chatgpt', title: 'ChatGPT', url: 'https://chatgpt.com/' },
  { id: 'claude', title: 'Claude', url: 'https://claude.ai/' },
  { id: 'grok', title: 'Grok', url: 'https://grok.com/' },
  { id: 'gemini', title: 'Gemini', url: 'https://gemini.google.com/' },
] as const
export type Voice = 'auto' | 'female' | 'male'
export function sunoSongUrl(value: string): string | null {
  try {
    const url = new URL(value.trim())
    if (url.protocol !== 'https:' || url.hostname !== 'suno.com' || url.port || url.username || url.password ||
        !/^\/song\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/?$/i.test(url.pathname)) return null
    return 'https://suno.com' + url.pathname.replace(/\/$/, '')
  } catch { return null }
}
export function musicRequest(draft: Draft, style: string, voice: Voice) {
  return { title: draft.title.trim() || 'Без назви', lyrics: draft.text, style: style.trim(), vocal_gender: voice === 'auto' ? undefined : voice }
}
export function musicPrompt(draft: Draft, style: string, voice: Voice) {
  return JSON.stringify(musicRequest(draft, style, voice), null, 2)
}

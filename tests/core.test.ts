import { expect, test } from 'vitest'
import { analyze } from '../src/analysis'
import { buildPrompt, categories, criteria, parseReview } from '../src/review'
import { initial, loadStudio, saveStudio } from '../src/storage'

test('preserves physical line numbers, handles CRLF, counts vowels and recognizes sections', () => {
  const result = analyze('[Куплет 1]\r\nЇжак і єнот\r\nТінь\r\n\r\n[Приспів]\r\nСпіваю я', 'uk')
  expect(result.sections.map(section => [section.kind, section.spread])).toEqual([['verse', 4], ['chorus', 0]])
  expect(result.sections.flatMap(section => section.lines.map(line => [line.number, line.count]))).toEqual([[2, 5], [3, 1], [6, 4]])
  expect(analyze('Припев:\nЁжик, вьюга и рысь', 'ru').sections[0]).toMatchObject({ kind: 'chorus', min: 6 })
  expect(analyze('\n[Приспів]\n', 'uk').sections).toEqual([])
})

test('normalizes accented repeats and apostrophes and reports vocal cues', () => {
  const result = analyze("П’ятий п'я́тий\nІнструменталісти\nЛіс вкрив\nЛіс, вкрив", 'uk')
  expect(result.repeats).toContainEqual({ word: "п'ятий", count: 2, lines: [1] })
  expect(result.repeats).toContainEqual({ word: 'ліс', count: 2, lines: [3, 4] })
  expect(result.vocal).toContainEqual({ line: 3, word: 'Ліс вкрив', cluster: 'с вкр' })
  expect(result.vocal.some(item => item.line === 4)).toBe(false)
  expect(result.vocal.some(item => item.word === 'Інструменталісти')).toBe(true)
  expect(analyze('Контрпропозиція', 'uk').vocal[0].cluster).toBe('нтрпр')
})

test('prompt covers all criteria and categories and the parser checks exact quotes', () => {
  const text = '[Куплет]\n Моя весна '
  const finding = { line: 2, quote: ' Моя весна ', criterion: 'imagery', category: 'style', comment: 'Подумайте про деталь.' }
  const document = { version: 1, findings: [finding] }
  const prompt = buildPrompt(text, 'uk')
  for (const id of [...Object.keys(criteria), ...Object.keys(categories)]) expect(prompt).toContain(id)
  expect(prompt).toContain(JSON.stringify(finding.quote))
  expect(parseReview('```json\n' + JSON.stringify(document) + '\n```', text, 'uk')).toEqual(document)
  expect(() => parseReview(JSON.stringify(document), text.trim(), 'uk')).toThrow('line')
  expect(() => parseReview(JSON.stringify({ version: 1, findings: [{ ...finding, category: 'constructor' }] }), text, 'uk')).toThrow('schema')
  expect(() => parseReview(JSON.stringify({ version: 1, findings: [{ ...finding, line: 1, quote: '[Куплет]' }] }), text, 'uk')).toThrow('line')
  expect(parseReview('{"version":1,"findings":[]}', text, 'uk').findings).toEqual([])
})

test('local storage round trip and fallback on malformed data', () => {
  const records = new Map<string, string>()
  const store = { getItem: (key: string) => records.get(key) ?? null, setItem: (key: string, value: string) => { records.set(key, value) } }
  expect(loadStudio(store)).toEqual(initial)
  const studio = { ...initial, theme: 'dark' as const, original: initial.draft, revisions: [{ ...initial.draft, id: 'one', date: new Date(0).toISOString() }] }
  saveStudio(store, studio)
  expect(loadStudio(store)).toEqual(studio)
  expect(loadStudio({ getItem: () => '{' })).toEqual(initial)
})

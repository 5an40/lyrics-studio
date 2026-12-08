export type Language = 'uk' | 'ru'
export type SectionKind = 'verse' | 'chorus' | 'bridge' | 'other'

const vowels = { uk: /[аеєиіїоуюя]/giu, ru: /[аеёиоуыэюя]/giu }
const syllables = (word: string, language: Language) => (word.match(vowels[language]) ?? []).length
const clusters = /[бвгґджзйклмнпрстфхцчшщ]{4,}/giu
const heading = /^\[([^\]]+)\]$|^((?:куплет|приспів|припев|бридж|місток|verse|chorus|bridge)(?:\s+\d+)?):?$/iu

export function analyze(text: string, language: Language) {
  const sections: { kind: SectionKind; title: string; lines: { number: number; text: string; count: number }[] }[] = []
  const occurrences = new Map<string, number[]>()
  const vocal: { line: number; word: string; cluster?: string }[] = []
  let section: typeof sections[number] | undefined
  let nextTitle = ''
  let nextKind: SectionKind = 'other'

  text.split(/\r\n?|\n/).forEach((raw, index) => {
    const line = raw.trim().normalize('NFC')
    const label = line.match(heading)
    if (label) {
      nextTitle = label[1] ?? label[2]
      nextKind = /^(приспів|припев|chorus)(?=\s|$)/iu.test(nextTitle) ? 'chorus'
        : /^(куплет|verse)(?=\s|$)/iu.test(nextTitle) ? 'verse'
        : /^(бридж|місток|bridge)(?=\s|$)/iu.test(nextTitle) ? 'bridge' : 'other'
      section = undefined
      return
    }
    if (!line) {
      section = undefined
      return
    }
    if (!section) {
      section = { kind: nextKind, title: nextTitle, lines: [] }
      sections.push(section)
      nextTitle = ''
      nextKind = 'other'
    }
    const number = index + 1
    section.lines.push({ number, text: raw, count: syllables(line, language) })
    const words = [...line.matchAll(/\p{Script=Cyrillic}[\p{Script=Cyrillic}\p{M}]*(?:['’ʼ-]\p{Script=Cyrillic}[\p{Script=Cyrillic}\p{M}]*)*/gu)]
    for (const [word] of words) {
      const key = word.toLowerCase().replace(/[’ʼ]/g, "'").replace(/\u0301/g, '')
      const lines = occurrences.get(key) ?? []
      lines.push(number)
      occurrences.set(key, lines)
      const cluster = word.match(clusters)?.[0]
      if (cluster || syllables(word, language) >= 5) vocal.push({ line: number, word, cluster })
    }
    for (let i = 1; i < words.length; i++) {
      const previous = words[i - 1]
      const current = words[i]
      if (!/^\s+$/u.test(line.slice(previous.index + previous[0].length, current.index))) continue
      const end = previous[0].match(/[бвгґджзйклмнпрстфхцчшщ]+$/iu)?.[0] ?? ''
      const start = current[0].match(/^[бвгґджзйклмнпрстфхцчшщ]+/iu)?.[0] ?? ''
      if (end && start && end.length + start.length >= 4) {
        vocal.push({ line: number, word: previous[0] + ' ' + current[0], cluster: end + ' ' + start })
      }
    }
  })

  const repeats = [...occurrences].filter(([, lines]) => lines.length > 1)
    .map(([word, lines]) => ({ word, count: lines.length, lines: [...new Set(lines)] }))
    .sort((a, b) => b.count - a.count)
  return { repeats, vocal, sections: sections.map(section => {
    const counts = section.lines.map(line => line.count)
    let min = counts[0]
    let max = counts[0]
    for (const count of counts) {
      min = Math.min(min, count)
      max = Math.max(max, count)
    }
    return { ...section, min, max, spread: max - min }
  }) }
}

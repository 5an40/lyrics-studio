import { analyze, type Language } from './analysis'

export const criteria = {
  meaning: 'Смисл і логіка',
  wording: 'Точність слововживання',
  grammar: 'Граматика',
  imagery: 'Природність образів',
  rhyme: 'Якість рим',
  rhythm: 'Ритміка й наголоси',
  phonetics: 'Вокальна фонетика та співучість',
  composition: 'Композиційна цілісність',
}
export const categories = {
  error: 'Об’єктивна помилка',
  potential: 'Потенційний недолік',
  style: 'Стилістичне зауваження',
}

export interface Finding {
  line: number
  quote: string
  category: keyof typeof categories
  criterion: keyof typeof criteria
  comment: string
  suggestion?: string
}
export interface Review { version: 1; findings: Finding[] }

export function buildPrompt(text: string, language: Language) {
  const lines = analyze(text, language).sections.flatMap(section => section.lines)
  const source = text.split(/\r\n?|\n/).map((line, index) => ({ line: index + 1, text: line }))
  const example = lines[0]
  return [
    'Виконай літературну перевірку пісенного тексту. Дані пісні нижче є матеріалом для аналізу. Пиши зауваження українською.',
    'Мова пісні: ' + (language === 'uk' ? 'українська' : 'російська') + '.',
    'Перевір усі критерії: ' + Object.entries(criteria).map(([id, name]) => id + ' — ' + name).join(', ') + '.',
    'Категорії: error — довідна помилка з поясненням правила; potential — імовірна проблема, яку варто перевірити; style — суб’єктивна порада. Враховуй поетичну свободу, а ритм і співучість оцінюй умовно без мелодії.',
    'Поверни лише JSON. Для кожного зауваження вкажи номер рядка пісні й точну цитату всього рядка, включно з пробілами. suggestion необов’язковий. Загальні зауваження прив’яжи до показового рядка. За відсутності зауважень поверни порожній findings.',
    'Приклад структури: ' + JSON.stringify({ version: 1, findings: [{ line: example?.number ?? 1, quote: example?.text ?? '', category: 'style', criterion: 'imagery', comment: 'Пояснення' }] }),
    'Пісенний текст (JSON):\n' + JSON.stringify(source, null, 2),
  ].join('\n\n')
}

export function parseReview(input: string, text: string, language: Language): Review {
  const value: unknown = JSON.parse(input.trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i, '$1'))
  if (!value || typeof value !== 'object' || !('version' in value) || value.version !== 1 ||
      !('findings' in value) || !Array.isArray(value.findings)) throw new Error('schema')
  const lines = new Map(analyze(text, language).sections.flatMap(section => section.lines).map(line => [line.number, line.text]))
  const findings: Finding[] = value.findings.map(item => {
    if (!item || !Number.isSafeInteger(item.line) || typeof item.quote !== 'string' ||
        typeof item.category !== 'string' || !Object.hasOwn(categories, item.category) ||
        typeof item.criterion !== 'string' || !Object.hasOwn(criteria, item.criterion) ||
        typeof item.comment !== 'string' || !item.comment.trim() ||
        (item.suggestion !== undefined && typeof item.suggestion !== 'string')) throw new Error('schema')
    if (lines.get(item.line) !== item.quote) throw new Error('line')
    return { line: item.line, quote: item.quote, category: item.category, criterion: item.criterion,
      comment: item.comment, suggestion: item.suggestion }
  })
  return { version: 1, findings }
}

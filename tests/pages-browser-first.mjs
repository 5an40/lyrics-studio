import assert from 'node:assert/strict'
import { chromium, firefox } from 'playwright'

const entry = new URL('https://5an40.github.io/lyrics-studio/browser-first/')

for (const [label, engine, viewport] of [
  ['Chromium desktop', chromium, { width: 1280, height: 900 }],
  ['Chromium mobile viewport', chromium, { width: 390, height: 844 }],
  ['Firefox desktop', firefox, { width: 1280, height: 900 }],
]) {
  const browser = await engine.launch()
  try {
    const context = await browser.newContext({ viewport, serviceWorkers: 'block' })
    const page = await context.newPage()
    const unexpected = []
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await context.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin === entry.origin && url.pathname.startsWith(entry.pathname) &&
          route.request().method() === 'GET') return route.continue()
      unexpected.push(url.origin + url.pathname)
      return route.abort()
    })
    await page.goto(entry.href)
    const lyrics = page.getByRole('textbox', { name: 'Пісенний текст' })
    await lyrics.fill('Сходить сонце над водою')
    await page.getByText('Сходить сонце над водою', { exact: true }).first().waitFor()
    await page.getByRole('button', { name: 'Перевірка ChatGPT' }).click()
    await page.getByText('У цій публікації доступні локальна перевірка тексту й ручний обмін із ChatGPT.').waitFor()
    assert.equal(await page.getByRole('button', { name: 'Інтелектуальна перевірка через Codex' }).count(), 0)
    assert.match(await page.getByLabel('Запит для ChatGPT').inputValue(), /Сходить сонце над водою/)
    await page.getByLabel('Відповідь JSON').fill(JSON.stringify({ version: 1, findings: [{
      line: 1, quote: 'Сходить сонце над водою', category: 'style', criterion: 'imagery', comment: 'Контрольний коментар.',
    }] }))
    await page.getByRole('button', { name: 'Імпортувати зауваження' }).click()
    await page.getByText('Контрольний коментар.', { exact: true }).waitFor()
    await page.reload()
    assert.equal(await lyrics.inputValue(), 'Сходить сонце над водою')
    await page.getByRole('button', { name: 'Перевірка ChatGPT' }).click()
    await page.getByText('Контрольний коментар.', { exact: true }).waitFor()
    assert.ok(await page.evaluate(() => localStorage.getItem('lyrics-studio.browser-first.v1')))
    assert.equal(await page.evaluate(() => localStorage.getItem('lyrics-studio.v1')), null)
    assert.deepEqual(unexpected, [])
    assert.deepEqual(errors, [])
    console.log(label + ': HTTPS page, local analysis, manual JSON, persistence, no other network requests')
  } finally {
    await browser.close()
  }
}

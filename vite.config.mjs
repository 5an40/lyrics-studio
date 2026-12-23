import { defineConfig } from 'vite'
import { buildPrompt, parseReview } from './src/review'
import { reviewWithCodex } from './server/codex.mjs'
import { sunoMiddleware } from './server/suno.mjs'

function codexReview() {
  let busy = false
  function configure(server) {
    server.middlewares.use('/api/codex-review', async (req, res) => {
      const respond = (status, body) => {
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
        res.end(JSON.stringify(body))
      }
      const host = '127.0.0.1:' + req.socket.localPort
      if (req.method !== 'POST' || req.headers.host !== host || req.headers.origin !== 'http://' + host ||
          req.headers['content-type'] !== 'application/json' || req.headers['sec-fetch-site'] !== 'same-origin') {
        return respond(403, { error: 'request' })
      }
      if (busy) return respond(409, { error: 'busy' })
      if (Number(req.headers['content-length']) > 65_536) return respond(413, { error: 'size' })
      busy = true
      try {
        const chunks = []
        let size = 0
        for await (const chunk of req) {
          size += chunk.length
          if (size <= 65_536) chunks.push(chunk)
        }
        if (size > 65_536) return respond(413, { error: 'size' })
        let payload
        try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
        catch { return respond(400, { error: 'request' }) }
        const { text, language } = payload ?? {}
        if (typeof text !== 'string' || !text.trim() || !['uk', 'ru'].includes(language)) {
          return respond(400, { error: 'request' })
        }
        const answer = await reviewWithCodex(server.config.root, buildPrompt(text, language))
        try { return respond(200, { review: parseReview(answer, text, language) }) }
        catch { return respond(502, { error: 'invalid' }) }
      } catch (error) {
        const code = ['launch', 'auth', 'timeout', 'invalid'].includes(error.message) ? error.message : 'connection'
        return respond(502, { error: code })
      } finally {
        busy = false
      }
    })
  }
  return { name: 'lyrics-codex-review', configureServer: configure, configurePreviewServer: configure }
}

export default defineConfig(({ mode }) => ({
  test: { include: ['tests/**/*.test.ts'] },
  ...(['codex','studio-local'].includes(mode) ? {
    server: {
      host: '127.0.0.1', port: 54191, strictPort: true,
      watch: { ignored: ['**/.codex-local/**'] },
      fs: { allow: ['.'], deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.codex-local/**'] },
    },
    preview: { host: '127.0.0.1', port: 54191, strictPort: true },
    plugins: [...(mode === 'codex' ? [codexReview()] : []), sunoMiddleware()],
  } : {}),
}))

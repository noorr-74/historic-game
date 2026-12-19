import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, normalize, resolve } from 'node:path'

// أداة تطوير فقط (لا تدخل في بناء الإنتاج): تسمح لصفحة convert.html بحفظ ملفات محوّلة
// (webp وjson) داخل public/assets. مقيّدة بمسار assets/ وبامتدادات محددة وبحجم أقصى.
function devSave(): Plugin {
  const root = resolve('public')
  return {
    name: 'dev-save',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__save', (req, res) => {
        const url = new URL(req.url ?? '', 'http://localhost')
        const rel = normalize(url.searchParams.get('path') ?? '').replace(/\\/g, '/')
        const ok = req.method === 'POST' && rel.startsWith('assets/') && !rel.includes('..') && /\.(webp|json)$/.test(rel)
        if (!ok) {
          res.statusCode = 400
          res.end('bad request')
          return
        }
        const chunks: Buffer[] = []
        let size = 0
        req.on('data', (c: Buffer) => {
          size += c.length
          if (size <= 8 * 1024 * 1024) chunks.push(c)
        })
        req.on('end', () => {
          if (size > 8 * 1024 * 1024) {
            res.statusCode = 413
            res.end('too large')
            return
          }
          const target = join(root, rel)
          mkdirSync(dirname(target), { recursive: true })
          writeFileSync(target, Buffer.concat(chunks))
          res.end(`saved ${rel} ${size}`)
        })
      })
    },
  }
}

// صفحتين في البناء: اللعبة (index.html) ولوحة المستر (teacher.html)
export default defineConfig({
  plugins: [react(), devSave()],
  build: { rollupOptions: { input: { main: resolve("index.html"), teacher: resolve("teacher.html") } } },
})

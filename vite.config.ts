import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, normalize, resolve } from 'node:path'

// نسخة التجربة: رابط أي برانش غير master على Vercel (أو HG_DEMO=1 محليًا). من غير قاعدة بيانات الطلبة خالص،
// وبأسئلة وهمية، وبتفتح على شارع الوحدة الجديدة. كده التجارب ما تدخلش في الترتيب ولا لوحة المستر.
const DEMO = process.env.VERCEL_ENV === 'preview' || process.env.HG_DEMO === '1'
if (DEMO) {
  process.env.VITE_SUPABASE_URL = ''
  process.env.VITE_SUPABASE_ANON_KEY = ''
}
const DEMO_QUESTIONS = `export const QUESTIONS = Array.from({ length: 40 }, (_, i) => {
  const a = 2 + (i % 9), b = 3 + ((i * 7) % 8)
  return { id: 'demo-' + i, text: 'سؤال تجربة: ' + a + ' + ' + b + ' = كام؟', choices: [a + b, a + b + 1, a + b - 1, a + b + 3].map(String), correct: 0, level: i < 10 ? 'easy' : i < 20 ? 'medium' : 'hard' }
})`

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

// رقم النسخة: بيتحط في الكود وفي dist/version.json. اللعبة بتقارنهم وهي في شاشة البداية،
// ولو لقت نسخة أحدث على الموقع بتحدّث نفسها (src/update.ts). في التطوير = dev ومفيش مقارنة.
function buildVersion(): Plugin {
  const id = Date.now().toString(36)
  return {
    name: 'build-version',
    config(_, env) {
      return { define: { __BUILD_ID__: JSON.stringify(env.command === 'build' ? id : 'dev'), __DEMO__: JSON.stringify(DEMO) } }
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ v: id }) })
    },
  }
}

// بنك الأسئلة بالإجابات (src/content/question-bank.ts) ما يدخلش أي بناء خالص: الطالب كان هيقدر يقرا
// الإجابات من كود الصفحة. بنبدّله بملف فاضي، واللعبة بتاخد الأسئلة من السيرفر من غير الإجابة الصح.
// اللعب من غير سيرفر (بالبنك) شغال في التطوير بس (npx vite). وVercel لما يبني من GitHub لازم يكون عنده
// بيانات Supabase، وإلا البناء يقف بدل ما يطلع لعبة من غير سيرفر.
function stripAnswerBank(): Plugin {
  const STUB = '\0empty-question-bank'
  return {
    name: 'strip-answer-bank',
    apply: (_, env) => {
      if (env.command !== 'build') return false
      if (process.env.VERCEL && !DEMO && !loadEnv(env.mode, process.cwd(), '').VITE_SUPABASE_URL)
        throw new Error('VITE_SUPABASE_URL مش متضاف في إعدادات Vercel')
      return true
    },
    enforce: 'pre',
    resolveId(id) {
      return /(^|\/)question-bank(\.ts)?$/.test(id) ? STUB : null
    },
    load(id) {
      return id === STUB ? (DEMO ? DEMO_QUESTIONS : 'export const QUESTIONS = []') : null
    },
  }
}

// صفحتين في البناء: اللعبة (index.html) ولوحة المستر (teacher.html)
export default defineConfig({
  plugins: [stripAnswerBank(), react(), devSave(), buildVersion()],
  build: { rollupOptions: { input: { main: resolve("index.html"), teacher: resolve("teacher.html") } } },
})

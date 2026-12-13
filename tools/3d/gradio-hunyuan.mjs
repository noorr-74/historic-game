// Gradio queue client for the Hunyuan3D spaces (no dependencies).
// usage: node gradio-hunyuan.mjs <base-url> <endpoint> <out-dir> key=imagePath [key=imagePath ...]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { basename } from 'node:path'
import { randomBytes } from 'node:crypto'

const [base, endpoint, outDir, ...pairs] = process.argv.slice(2)
const session = randomBytes(6).toString('hex')
const H = process.env.HF_TOKEN ? { Authorization: `Bearer ${process.env.HF_TOKEN}` } : {}
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)

const config = await (await fetch(`${base}/config`, { headers: H })).json()
const prefix = config.api_prefix ?? ''
const info = await (await fetch(`${base}${prefix}/info`, { headers: H }).then((r) => (r.ok ? r : fetch(`${base}/info`, { headers: H })))).json()
log('api prefix:', JSON.stringify(prefix), 'endpoint:', endpoint)
const dep = config.dependencies.find((x) => x.api_name === endpoint)
if (!dep) throw new Error('endpoint not found: ' + endpoint)
const params = info.named_endpoints['/' + endpoint].parameters
log('params:', params.map((p) => `${p.parameter_name}=${JSON.stringify(p.parameter_default)}`).join(', ').slice(0, 600))

const images = Object.fromEntries(pairs.map((p) => p.split('=')))
// تعديل معاملات من البيئة: HY_SET=octree_resolution=384,steps=20
const overrides = Object.fromEntries((process.env.HY_SET ?? '').split(',').filter(Boolean).map((kv) => kv.split('=')))

async function upload(path) {
  const form = new FormData()
  form.append('files', new Blob([readFileSync(path)], { type: 'image/png' }), basename(path))
  const r = await fetch(`${base}${prefix}/upload`, { method: 'POST', body: form, headers: H })
  if (!r.ok) throw new Error('upload failed ' + r.status)
  return (await r.json())[0]
}

// build the data array aligned to the handler inputs (hidden State components take null)
const typeOf = (id) => config.components.find((c) => c.id === id)?.type
const data = []
let pi = 0
for (const id of dep.inputs) {
  if (typeOf(id) === 'state') { data.push(null); continue }
  const p = params[pi++]
  if (images[p.parameter_name]) {
    const remote = await upload(images[p.parameter_name])
    log('uploaded', p.parameter_name, '->', remote)
    data.push({ path: remote, meta: { _type: 'gradio.FileData' }, orig_name: basename(images[p.parameter_name]), mime_type: 'image/png' })
  } else if (overrides[p.parameter_name] !== undefined) {
    const v = overrides[p.parameter_name]
    data.push(typeof p.parameter_default === 'number' ? Number(v) : v)
  } else if (p.parameter_name === 'randomize_seed') {
    data.push(false)
  } else {
    data.push(p.parameter_has_default ? p.parameter_default : null)
  }
}
log('inputs:', dep.inputs.length, 'data:', data.length)

const j = await fetch(`${base}${prefix}/queue/join`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...H },
  body: JSON.stringify({ data, fn_index: dep.id, session_hash: session, event_data: null, trigger_id: null }),
})
if (!j.ok) throw new Error(`join failed ${j.status}: ${(await j.text()).slice(0, 400)}`)
const eventId = (await j.json()).event_id
const res = await fetch(`${base}${prefix}/queue/data?session_hash=${session}`, { headers: H })
const reader = res.body.getReader()
const dec = new TextDecoder()
let buf = ''
let output = null
loop: for (;;) {
  const { value, done } = await reader.read()
  if (done) break
  buf += dec.decode(value, { stream: true })
  let idx
  while ((idx = buf.indexOf('\n\n')) >= 0) {
    const chunk = buf.slice(0, idx)
    buf = buf.slice(idx + 2)
    const line = chunk.split('\n').find((l) => l.startsWith('data:'))
    if (!line) continue
    const msg = JSON.parse(line.slice(5))
    if (msg.event_id && msg.event_id !== eventId) continue
    if (msg.msg === 'estimation') log('queue rank', msg.rank, '/', msg.queue_size, 'eta', msg.rank_eta)
    if (msg.msg === 'process_starts') log('started')
    if (msg.msg === 'process_completed') {
      if (!msg.success) throw new Error('failed: ' + JSON.stringify(msg.output).slice(0, 600))
      output = msg.output.data
      break loop
    }
  }
}
reader.cancel().catch(() => {})
if (!output) throw new Error('no output')
log('output summary:', JSON.stringify(output).slice(0, 500))
mkdirSync(outDir, { recursive: true })
let n = 0
const walk = async (v) => {
  if (v && typeof v === 'object') {
    if (v.path || v.url) {
      const url = v.url || `${base}${prefix}/file=${v.path}`
      const r = await fetch(url, { headers: H })
      if (!r.ok) { log('download failed', url, r.status); return }
      const bytes = Buffer.from(await r.arrayBuffer())
      const ext = (v.orig_name || v.path || '').split('.').pop() || 'bin'
      const target = `${outDir}/out${n++}.${ext}`
      writeFileSync(target, bytes)
      log('saved', target, bytes.length, 'bytes; magic =', JSON.stringify(bytes.subarray(0, 4).toString('latin1')))
    } else for (const x of Object.values(v)) await walk(x)
  }
}
await walk(output)

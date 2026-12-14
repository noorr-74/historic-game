// أداة تطوير: تحويل أصول اللعبة إلى صيغ أخف، وحفظها عبر نقطة /__save في خادم التطوير (انظر vite.config.ts).
//  - PNG -> WebP (مع الشفافية)
//  - حركات FBX -> JSON مضغوط (حذف أصابع اليد والقدم، وإعادة أخذ عينات بمعدل أقل، وتقريب الأرقام، وقص الطويل)
// الاستخدام: افتح /convert.html?job=images أو ?job=anims (أو الاثنين) وانتظر "تم".
import * as THREE from 'three'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'

const logEl = document.getElementById('log')!
const log = (s: string): void => {
  logEl.textContent += '\n' + s
}

async function save(path: string, body: Blob | string): Promise<void> {
  const r = await fetch(`/__save?path=${encodeURIComponent(path)}`, { method: 'POST', body })
  if (!r.ok) throw new Error(`save ${path}: ${r.status} ${await r.text()}`)
}

const IMAGES: Array<[string, number]> = [
  ['cairo/cairo-awning', 0.88],
  ['cairo/cairo-cart', 0.88],
  ['cairo/cairo-crate', 0.88],
  ['cairo/cairo-facade-a', 0.8],
  ['cairo/cairo-facade-b', 0.8],
  ['cairo/cairo-facade-c', 0.8],
  ['cairo/cairo-jars-stall', 0.88],
  ['cairo/cairo-palm', 0.86],
  ['cairo/coin', 0.9],
  ['cairo/question-book', 0.9],
  ['models/ali/front', 0.92],
  ['models/ali/back', 0.92],
  ['models/ali/face', 0.93],
  ['models/teacher/front', 0.92],
  ['models/teacher/back', 0.92],
  ['models/teacher/face', 0.93],
  ['models/teacher/head-front', 0.9],
  ['models/teacher/head-back', 0.9],
  ['models/teacher/head-left', 0.9],
  ['models/teacher/head-right', 0.9],
  ['models/teacher/body-front', 0.88],
  ['models/teacher/body-back', 0.88],
  ['models/teacher/hand-front', 0.9],
  ['models/teacher/hand-back', 0.9],
]

async function images(): Promise<void> {
  let before = 0
  let after = 0
  const only = new URLSearchParams(location.search).get('only') ?? ''
  for (const [name, q] of IMAGES) {
    if (only && !name.startsWith(only)) continue
    const res = await fetch(`/assets/${name}.png`)
    const buf = await res.blob()
    before += buf.size
    const bmp = await createImageBitmap(buf)
    const c = document.createElement('canvas')
    c.width = bmp.width
    c.height = bmp.height
    c.getContext('2d')!.drawImage(bmp, 0, 0)
    const webp: Blob = await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('toBlob'))), 'image/webp', q))
    after += webp.size
    await save(`assets/${name}.webp`, webp)
    log(`${name}: ${(buf.size / 1024).toFixed(0)}KB -> ${(webp.size / 1024).toFixed(0)}KB (${bmp.width}x${bmp.height})`)
  }
  log(`الصور: ${(before / 1048576).toFixed(2)}MB -> ${(after / 1048576).toFixed(2)}MB`)
}

// [اسم, معدل العينات في الثانية, أقصى مدة بالثواني (0 = كاملة)]
const ANIMS: Array<[string, number, number]> = [
  ['run', 30, 0],
  ['jump', 30, 0],
  ['slide', 30, 0],
  ['trip', 24, 0],
  ['idle', 10, 4],
  ['ali-angry', 20, 8],
]

const SKIP = /(Thumb|Index|Middle|Ring|Pinky|ToeBase|Toe_End|HeadTop_End|HandIndex)/

async function anims(): Promise<void> {
  const loader = new FBXLoader()
  let before = 0
  let after = 0
  for (const [name, fps, maxDur] of ANIMS) {
    const url = `/assets/models/anims/${name}.fbx`
    before += (await (await fetch(url)).blob()).size
    const group = await loader.loadAsync(url)
    const clip = group.animations[0]
    const dur = maxDur > 0 ? Math.min(maxDur, clip.duration) : clip.duration
    const steps = Math.max(2, Math.round(dur * fps) + 1)
    const times = Array.from({ length: steps }, (_, i) => +((i * dur) / (steps - 1)).toFixed(4))
    const tracks: Array<{ n: string; q: boolean; v: number[] }> = []
    let kept = 0
    for (const tr of clip.tracks) {
      const bone = tr.name.split('.')[0]
      if (SKIP.test(bone)) continue
      const isQ = tr.name.endsWith('.quaternion')
      if (!isQ && !tr.name.endsWith('.position')) continue // نتجاهل scale
      // الموضع يُحتفظ به للورك فقط
      if (!isQ && !bone.endsWith('Hips')) continue
      // createInterpolant موجودة في three لكنها غير معرّفة في ملفات الأنواع
      const interp = (tr as unknown as { createInterpolant(): THREE.Interpolant }).createInterpolant()
      const size = isQ ? 4 : 3
      const values: number[] = []
      for (const t of times) {
        const out = interp.evaluate(t)
        for (let k = 0; k < size; k++) values.push(+out[k].toFixed(isQ ? 4 : 4))
      }
      tracks.push({ n: tr.name, q: isQ, v: values })
      kept++
    }
    const json = JSON.stringify({ name, duration: times[times.length - 1], times, tracks })
    after += json.length
    await save(`assets/models/anims/${name}.json`, json)
    log(`${name}: ${clip.tracks.length} tracks -> ${kept}, ${clip.duration.toFixed(2)}s -> ${dur.toFixed(2)}s @${fps}fps, ${(json.length / 1024).toFixed(0)}KB`)
  }
  log(`الحركات: ${(before / 1048576).toFixed(2)}MB -> ${(after / 1048576).toFixed(2)}MB`)
}

const jobs = (new URLSearchParams(location.search).get('job') ?? 'images,anims').split(',')
try {
  if (jobs.includes('images')) await images()
  if (jobs.includes('anims')) await anims()
  log('تم.')
} catch (e) {
  log('خطأ: ' + String(e))
}
void THREE

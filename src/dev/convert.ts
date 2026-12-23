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
  ['models/teacher/body-uv', 0.9],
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

/**
 * صور المشاهد (بخلفية رمادية #E6E6E6): نحذف الخلفية بالملء من الحواف (فلا يُحذف رمادي داخل الشخصية)،
 * ثم نخفف حافة الشخصية ونزيل لون الخلفية من البكسلات الحدّية، ونحفظ WebP بشفافية.
 */
const SCENES = [
  'scene-teacher-intro',
  'scene-ali-intro',
  'scene-catch-close',
  'scene-catch-close-side',
  'scene-catch-wide',
  'scene-teacher-caught-front',
  'scene-ali-grab-front',
]

async function scenes(): Promise<void> {
  const onlyScenes = new URLSearchParams(location.search).get('only') ?? ''
  for (const name of SCENES) {
    if (onlyScenes && !onlyScenes.split(',').map((s) => 'scene-' + s).includes(name)) continue
    const res = await fetch(`/assets/scenes-src/${name}.png`)
    const bmp = await createImageBitmap(await res.blob())
    const w = bmp.width
    const h = bmp.height
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const ctx = c.getContext('2d')!
    ctx.drawImage(bmp, 0, 0)
    const img = ctx.getImageData(0, 0, w, h)
    const d = img.data
    // إطار من بكسلين حول الصورة يُعامل خلفية دائمًا (التصغير يترك حافة باهتة تظهر كخط)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) {
          const i = (y * w + x) * 4
          d[i] = d[i + 1] = d[i + 2] = 230
        }
      }
    }
    // الخلفية: رمادي #E6E6E6 بتفاوت صغير، أو رمادي محايد (بلا صبغة) أغمق/أفتح قليلًا لالتقاط خطوط الدرزات الباهتة في الصور المولدة
    const isBg = (i: number): boolean => {
      const r = d[i]
      const g = d[i + 1]
      const b = d[i + 2]
      if (Math.abs(r - 230) <= 12 && Math.abs(g - 230) <= 12 && Math.abs(b - 230) <= 12) return true
      const mx = Math.max(r, g, b)
      const mn = Math.min(r, g, b)
      return mx - mn <= 7 && Math.abs((r + g + b) / 3 - 230) <= 40
    }
    const bg = new Uint8Array(w * h)
    const stack: number[] = []
    const push = (x: number, y: number): void => {
      if (x < 0 || y < 0 || x >= w || y >= h) return
      const p = y * w + x
      if (bg[p] || !isBg(p * 4)) return
      bg[p] = 1
      stack.push(p)
    }
    for (let x = 0; x < w; x++) {
      push(x, 0)
      push(x, h - 1)
    }
    for (let y = 0; y < h; y++) {
      push(0, y)
      push(w - 1, y)
    }
    while (stack.length) {
      const p = stack.pop()!
      const x = p % w
      const y = (p - x) / w
      push(x + 1, y)
      push(x - 1, y)
      push(x, y + 1)
      push(x, y - 1)
    }
    // نطاق الحافة: بكسلات ليست خلفية لكنها ضمن 3 بكسل من الخلفية
    let dist = new Uint8Array(w * h) // 0 = خلفية
    for (let p = 0; p < w * h; p++) dist[p] = bg[p] ? 0 : 255
    for (let pass = 1; pass <= 5; pass++) {
      const next = dist.slice()
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const p = y * w + x
          if (dist[p] !== 255) continue
          if (dist[p - 1] === pass - 1 || dist[p + 1] === pass - 1 || dist[p - w] === pass - 1 || dist[p + w] === pass - 1) next[p] = pass
        }
      }
      dist = next
    }
    // نأكل 3 بكسل من حافة الشخصية (بكسلات الحافة ممزوجة برمادي الخلفية فتظهر كخط رمادي)، ثم نخفف الحافة تدريجيًا
    const edgeAlpha = [0, 0, 0, 0, 0.45, 0.8]
    for (let p = 0; p < w * h; p++) {
      const i = p * 4
      const k = dist[p]
      if (k === 255) continue
      d[i + 3] = Math.round((edgeAlpha[k] ?? 1) * 255)
    }    ctx.putImageData(img, 0, 0)
    const webp: Blob = await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('toBlob'))), 'image/webp', 0.9))
    await save(`assets/scenes/${name.replace('scene-', '')}.webp`, webp)
    log(`${name}: ${w}x${h} -> ${(webp.size / 1024).toFixed(0)}KB`)
  }
}


/**
 * أصول ديكور القاهرة (design/units/unit-1/street): واجهات، قطع منفصلة، أرضيات، خلفية.
 * key: all = حذف الرمادي #E6E6E6 من كل الحواف، top = من الأعلى فقط (الواجهات تتكرر أفقيًا فلا نثقب جانبيها)،
 * topsides = الأعلى والجانبان (الخلفية: أسفلها ضباب رملي)، none = ملء كامل (بلاطات)
 */
const WORLD: Array<[string, 'all' | 'top' | 'topsides' | 'none', number, boolean?]> = [
  ['facade-1', 'top', 0.84],
  ['facade-2', 'top', 0.84],
  ['facade-3', 'top', 0.84],
  ['facade-4', 'top', 0.84],
  ['balcony-soldiers', 'all', 0.88],
  ['awning-red', 'all', 0.88],
  ['awning-teal', 'all', 0.88],
  ['lantern-set', 'all', 0.88],
  ['copper-stall', 'all', 0.88, true],
  ['cart-new', 'all', 0.88, true],
  ['ground-cobble', 'none', 0.86],
  ['sidewalk-stone', 'none', 0.86],
  ['backdrop-citadel', 'topsides', 0.86],
]

/**
 * صور نهاية الجولة والليل (design/proposals/round، وخلفية الليل ونور الفانوس في design/units/unit-1/street، أمر 015). نفس مفاتيح WORLD.
 * القلعة بالليل فيها خربشة داكنة على القبتين من التوليد؛ نرممها (ROUND_FIX) قبل حذف الخلفية.
 */
const ROUND: Array<[string, 'all' | 'top' | 'topsides' | 'none', number, boolean?]> = [
  ['win-teacher', 'all', 0.9],
  ['win-ali', 'all', 0.9],
  ['magnet-pickup', 'all', 0.9],
  ['lantern-glow', 'all', 0.9],
  ['teaser-ali-eyes', 'none', 0.88],
  ['backdrop-citadel-night', 'topsides', 0.86],
]
// مستطيلات الترميم [x0, y0, x1, y1] لكل صورة (قيست بخريطة البكسلات الداكنة)
const ROUND_FIX: Record<string, Array<[number, number, number, number]>> = {
  'backdrop-citadel-night': [
    [1015, 326, 1130, 366],
    [1066, 557, 1092, 567],
  ],
}

/**
 * يرمم الخربشة: البكسلات الأغمق كثيرًا من وسيط المستطيل، بعيدًا عن حافة السماء بـ3 بكسل على الأقل
 * (حتى لا نلمس تنعيم حافة القبة)، ثم يملؤها بمتوسط جيرانها السليمة طبقة بعد طبقة.
 */
function inpaint(d: Uint8ClampedArray, w: number, boxes: Array<[number, number, number, number]>): number {
  let fixed = 0
  const lumAt = (x: number, y: number): number => {
    const i = (y * w + x) * 4
    return 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]
  }
  const isSky = (x: number, y: number): boolean => {
    const i = (y * w + x) * 4
    return Math.abs(d[i] - 230) < 12 && Math.abs(d[i + 1] - 230) < 12 && Math.abs(d[i + 2] - 230) < 12
  }
  for (const [x0, y0, x1, y1] of boxes) {
    const bw = x1 - x0
    const bh = y1 - y0
    const lums: number[] = []
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (!isSky(x, y)) lums.push(lumAt(x, y))
    lums.sort((a, b) => a - b)
    const median = lums[Math.floor(lums.length / 2)] ?? 128
    const bad = new Uint8Array(bw * bh)
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        if (isSky(x, y) || lumAt(x, y) >= 0.6 * median) continue
        let nearSky = false
        for (let k = 1; k <= 2 && !nearSky; k++) nearSky = isSky(x + k, y) || isSky(x, y - k) || isSky(x + k, y - k)
        if (!nearSky) bad[(y - y0) * bw + (x - x0)] = 1
      }
    }
    // نوسّع القناع بكسلًا لالتقاط الحافة الباهتة حول الخربشة
    const grown = bad.slice()
    for (let y = y0 + 1; y < y1 - 1; y++) {
      for (let x = x0 + 1; x < x1 - 1; x++) {
        const k = (y - y0) * bw + (x - x0)
        if (bad[k] || isSky(x, y) || lumAt(x, y) >= 0.85 * median) continue
        if (bad[k - 1] || bad[k + 1] || bad[k - bw] || bad[k + bw]) grown[k] = 1
      }
    }
    bad.set(grown)
    for (let pass = 0; pass < 40; pass++) {
      const next = bad.slice()
      let left = 0
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const k = (y - y0) * bw + (x - x0)
          if (!bad[k]) continue
          let sr = 0
          let sg = 0
          let sb = 0
          let n = 0
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx
              const ny = y + dy
              const inside = nx >= x0 && nx < x1 && ny >= y0 && ny < y1
              if (inside && bad[(ny - y0) * bw + (nx - x0)]) continue
              const j = (ny * w + nx) * 4
              sr += d[j]
              sg += d[j + 1]
              sb += d[j + 2]
              n++
            }
          }
          if (n >= 3) {
            const i = (y * w + x) * 4
            d[i] = sr / n
            d[i + 1] = sg / n
            d[i + 2] = sb / n
            next[k] = 0
            fixed++
          } else left++
        }
      }
      bad.set(next)
      if (!left) break
    }
  }
  return fixed
}

// الحنطور (أمر 018): صورتين للجري. من غير killGray عشان الحصان أبيض/رمادي فاتح
const HANTOUR: typeof WORLD = [
  ['hantour-1', 'all', 0.88],
  ['hantour-2', 'all', 0.88],
]

async function world(): Promise<void> {
  await keyed(WORLD, 'world-src', 'world')
}
async function round(): Promise<void> {
  await keyed(ROUND, 'round-src', 'round')
}

async function keyed(list: typeof WORLD, srcDir: string, destDir: string): Promise<void> {
  const only = new URLSearchParams(location.search).get('only')?.split(',')
  for (const [name, key, q, killGray] of list) {
    if (only && !only.includes(name)) continue
    const bmp = await createImageBitmap(await (await fetch(`/assets/${srcDir}/${name}.png`)).blob())
    const w = bmp.width
    const h = bmp.height
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const ctx = c.getContext('2d')!
    ctx.drawImage(bmp, 0, 0)
    const fix = ROUND_FIX[name]
    if (fix) {
      const img = ctx.getImageData(0, 0, w, h)
      log(`${name}: رممت ${inpaint(img.data, w, fix)} بكسل`)
      ctx.putImageData(img, 0, 0)
    }
    if (key !== 'none') {
      const img = ctx.getImageData(0, 0, w, h)
      const d = img.data
      // إطار بكسلين يُعامل خلفية (حسب key) فتُلتقط حافة التصغير الباهتة
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const top = y < 2
          const side = x < 2 || x >= w - 2
          const bottom = y >= h - 2
          const force = key === 'all' ? top || side || bottom : key === 'top' ? top : top || side
          if (force) {
            const i = (y * w + x) * 4
            d[i] = d[i + 1] = d[i + 2] = 230
          }
        }
      }
      const isBg = (i: number): boolean => {
        const r = d[i]
        const g = d[i + 1]
        const b = d[i + 2]
        if (Math.abs(r - 230) <= 12 && Math.abs(g - 230) <= 12 && Math.abs(b - 230) <= 12) return true
        return Math.max(r, g, b) - Math.min(r, g, b) <= 7 && Math.abs((r + g + b) / 3 - 230) <= 40
      }
      const bg = new Uint8Array(w * h)
      const stack: number[] = []
      const push = (x: number, y: number): void => {
        if (x < 0 || y < 0 || x >= w || y >= h) return
        const p = y * w + x
        if (bg[p] || !isBg(p * 4)) return
        bg[p] = 1
        stack.push(p)
      }
      for (let x = 0; x < w; x++) {
        push(x, 0)
        if (key === 'all') push(x, h - 1)
      }
      if (key !== 'top') {
        for (let y = 0; y < h; y++) {
          push(0, y)
          push(w - 1, y)
        }
      }
      while (stack.length) {
        const p = stack.pop()!
        const x = p % w
        const y = (p - x) / w
        push(x + 1, y)
        push(x - 1, y)
        push(x, y + 1)
        push(x, y - 1)
      }
      // نأكل بكسلين من حافة الجسم (ممزوجة برمادي الخلفية) ثم نخفف تدريجيًا
      let dist = new Uint8Array(w * h)
      for (let p = 0; p < w * h; p++) dist[p] = bg[p] ? 0 : 255
      for (let pass = 1; pass <= 4; pass++) {
        const next = dist.slice()
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const p = y * w + x
            if (dist[p] !== 255) continue
            if (dist[p - 1] === pass - 1 || dist[p + 1] === pass - 1 || dist[p - w] === pass - 1 || dist[p + w] === pass - 1) next[p] = pass
          }
        }
        dist = next
      }
      // الواجهات: لا نأكل الحواف الجانبية (تتكرر أفقيًا)، والبقية نأكل بكسلين
      const edgeAlpha = key === 'top' ? [0, 0.6, 1, 1, 1] : [0, 0, 0.5, 0.85, 1]
      for (let p = 0; p < w * h; p++) {
        const k = dist[p]
        if (k === 255) continue
        d[p * 4 + 3] = Math.round((edgeAlpha[k] ?? 1) * 255)
      }
      // الظل المرسوم تحت القطعة رمادي محايد فيظهر أبيض باهتًا على المشهد؛ نحذف كل رمادي محايد (اللعبة ترسم ظلها بنفسها)
      if (killGray) {
        for (let p = 0; p < w * h; p++) {
          const i = p * 4
          const mx = Math.max(d[i], d[i + 1], d[i + 2])
          const mn = Math.min(d[i], d[i + 1], d[i + 2])
          const avg = (d[i] + d[i + 1] + d[i + 2]) / 3
          if (mx - mn <= 16 && avg > 30 && avg < 250) d[i + 3] = 0
        }
      }
      ctx.putImageData(img, 0, 0)
    }
    const webp: Blob = await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('toBlob'))), 'image/webp', q))
    await save(`assets/${destDir}/${name}.webp`, webp)
    log(`${name}: ${w}x${h} -> ${(webp.size / 1024).toFixed(0)}KB`)
  }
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
  if (jobs.includes('scenes')) await scenes()
  if (jobs.includes('world')) await world()
  if (jobs.includes('round')) await round()
  if (jobs.includes('hantour')) await keyed(HANTOUR, 'world-src', 'world')
  log('تم.')
} catch (e) {
  log('خطأ: ' + String(e))
}
void THREE

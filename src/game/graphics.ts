// كارت الشاشة: فتحه، ومستوى الرسم اللي يناسب الموبايل، والصور الخفيفة.
//
// أغلب وقفات الرسومات على موبايلات ذاكرتها قليلة. فالموبايل اللي ذاكرته 4 جيجا أو أقل، أو اللي الصورة وقفت عنده
// قبل كده، بياخد نسخة نص المقاس من صور الشارع والسما (public/assets/lite)، وباقي الموبايلات بتاخد الأصلية.
import * as THREE from 'three'

// ---------- مستوى الرسم ----------
const KEY = 'hg.gfx'
/** بعد المدة دي من غير وقفات بننسى القديم (ممكن يكون غيّر الموبايل أو حدّث المتصفح) */
const FORGET_MS = 30 * 24 * 60 * 60 * 1000

function storedLosses(): number {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { n?: number; at?: number } | null
    return s && Date.now() - (s.at ?? 0) < FORGET_MS ? Number(s.n) || 0 : 0
  } catch {
    return 0
  }
}
/** كام مرة الصورة وقفت على الجهاز ده (محفوظة) */
let losses = storedLosses()
/** كام مرة وقفت من ساعة ما اللعبة اتفتحت */
let sessionLosses = 0
// كروم على أندرويد بيقول ذاكرة الموبايل بالتقريب (…1، 2، 4، 8). الأيفون ما بيقولش
const deviceMemory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8
const lowMemory = deviceMemory <= 4
const touch = window.matchMedia?.('(pointer: coarse)').matches ?? false

/** 0 = كامل، 1 = صور خفيفة، 2 = صور خفيفة ودقة رسم أقل (ذاكرته 2 جيجا أو أقل، أو الصورة بتقف عنده كتير) */
export function gfxLevel(): 0 | 1 | 2 {
  if (losses >= 3 || sessionLosses >= 2 || deviceMemory <= 2) return 2
  return losses > 0 || lowMemory ? 1 : 0
}
// أندرويد بيسحب كارت الشاشة من اللعبة لما الطالب يروح لتطبيق تاني، والخبر بيوصلنا بعد ما يرجع
let shownAt = -Infinity
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) shownAt = performance.now()
})
/** الطالب برّه اللعبة أو لسه راجع لها: الوقفة سببها الخروج، مش إن اللعبة تقيلة على موبايله */
export const wasAway = (): boolean => document.hidden || performance.now() - shownAt < 5000

export function noteLoss(): void {
  losses++
  sessionLosses++
  try {
    localStorage.setItem(KEY, JSON.stringify({ n: losses, at: Date.now() }))
  } catch {
    // تصفح خاص: نعرفها في الجلسة دي بس
  }
  shrinkTextures()
}
export const pixelRatio = (): number => Math.min(window.devicePixelRatio || 1, gfxLevel() < 2 ? 2 : 1.5)

// ---------- الصور الخفيفة ----------
const LITE = new Set([
  'world/clouds',
  'world/backdrop-citadel',
  'round/backdrop-citadel-night',
  'world/facade-1',
  'world/facade-2',
  'world/facade-3',
  'world/facade-4',
  'world/cart-new',
  'world/copper-stall',
  'world/balcony-soldiers',
  ...['house-a', 'house-b', 'house-c', 'road-limestone', 'quay-stone', 'wall-stone', 'mashrabiya', 'rail-blue', 'props', 'fort', 'line-stone', 'napoleon', 'battle', 'water', 'barrels', 'net', 'cannon', 'stone'].map((n) => `sec3-c1/${n}`),
])
function liteUrl(url: string): string | null {
  const m = /^(.*\/assets\/)(.+)\.webp$/.exec(url)
  return m && LITE.has(m[2]) ? `${m[1]}lite/${m[2]}.webp` : null
}
/** ملف الصورة اللي يناسب الموبايل ده */
export const texUrl = (url: string): string => (gfxLevel() > 0 && liteUrl(url)) || url

const full = new Map<THREE.Texture, string>()
/** صورة خلصت تحميل من الملف ده: لو الصورة وقفت بعدين هنبدّلها بالخفيفة من غير ما الطالب يعمل حاجة */
export function track(tex: THREE.Texture, loaded: string): THREE.Texture {
  const lite = liteUrl(loaded)
  if (lite) full.set(tex, lite)
  // الوقفة حصلت وهي لسه بتتحمّل
  if (lite && gfxLevel() > 0) shrinkTextures()
  return tex
}
if (import.meta.env.DEV) (window as unknown as { __full: typeof full }).__full = full
function shrinkTextures(): void {
  for (const [tex, url] of full) {
    full.delete(tex)
    new THREE.ImageLoader().load(url, (img) => {
      // المقاس اتغيّر: لازم القديمة تتمسح من كارت الشاشة الأول
      tex.dispose()
      tex.image = img
      tex.needsUpdate = true
    })
  }
}

// ---------- فتح كارت الشاشة ----------
/** المتصفح قديم وما يعرفش WebGL2 خالص: مفيش فايدة من المحاولة تاني */
export const noWebgl = (): boolean => typeof WebGL2RenderingContext === 'undefined'
let refusal = ''
/** آخر سبب قاله المتصفح لما رفض */
export const refusalReason = (): string => refusal

/** null لو المتصفح رفض (بيحصل دقايق بعد وقفة، أو والذاكرة مليانة): اللي بينادي بيحاول تاني بعد شوية */
export function openRenderer(): THREE.WebGLRenderer | null {
  if (noWebgl()) return null
  // على الموبايل كارت واحد، و high-performance بتخلي المتصفح يسحبه أسرع لما الطالب يخرج من الصفحة
  const power = touch ? 'default' : 'high-performance'
  const tries: THREE.WebGLRendererParameters[] = [{ antialias: false, powerPreference: 'low-power' }]
  if (gfxLevel() < 2) tries.unshift({ antialias: true, powerPreference: power })
  for (const t of tries) {
    const canvas = document.createElement('canvas')
    canvas.addEventListener('webglcontextcreationerror', (e) => (refusal = (e as WebGLContextEvent).statusMessage || refusal))
    try {
      const r = new THREE.WebGLRenderer({ canvas, ...t })
      // ساعات المتصفح بيدّي كارت "مسحوب" من الأول
      if (!r.getContext().isContextLost()) return r
      r.dispose()
    } catch {
      // نجرّب الطلب الأخف
    }
  }
  return null
}

import * as THREE from 'three'
import { buildAli, buildTeacher, type Rig } from './characters'
import { loadMixamoCharacter, type MixamoCharacter, type MixamoOptions } from './mixamoCharacter'
import type { Harbor } from './harbor'
import { HARBOR_FILES } from './harbor-files'
import type { World } from '../content/worlds'
import { setFez, Trail } from './cosmetics'
import { logError } from '../errors'
import { visibleWait, withRetry } from './retry'
import { gfxLevel, noteLoss, openRenderer, pixelRatio, texUrl, track, wasAway } from './graphics'
import { ICON_LANE, MID_LANE, STOPS, Tutorial, TUTORIAL_SPEED, type Gesture, type TutorialHud } from './tutorial'

// finish: لقطة الوصول للقلعة بعد آخر سؤال، ثم complete (كارت النتيجة). over: بعد لقطة الإمساك عند نفاد المحاولات
export type Phase = 'ready' | 'countdown' | 'running' | 'question' | 'stumble' | 'finish' | 'over' | 'complete'

export type RewardKind = 'magnet' | 'shield' | 'life'

export interface Hud {
  phase: Phase
  lives: number
  coins: number
  countdown: number
  magnetLeft: number
  shieldLeft: number
  loading: boolean
  /** مرحلة الجولة الحالية (0 صبح، 1 عصر، 2 مغرب، 3 ليل) = مرحلة السؤال التالي */
  stage: number
  /** عدد الأسئلة اللي اتحلّت (أو خلص وقتها) في الجولة */
  answered: number
  /** ثواني لقطة الإمساك (مقرّبة لعُشر الثانية) أو -1 خارجها؛ تعرض الواجهة صور الإمساك حسبها */
  catchT: number
  /** ثواني ظهور محمد علي بعد تعثر الحافة (مقرّبة لعُشر الثانية) أو -1 خارجها */
  bumpT: number
  /** ثواني لقطة الوصول للقلعة (مقرّبة لعُشر الثانية) أو -1 خارجها */
  finishT: number
  /** ديمو الطالب الجديد، أو null في الجولة العادية */
  tutorial: TutorialHud | null
}

// ---------- الجولة: الوحدة الأولى ----------
// 20 سؤالًا على 4 مراحل من اليوم في نفس شارع القاهرة. المرحلة تتحدد برقم السؤال التالي،
// وكل مرحلة أسرع وعوائقها أكثف من اللي قبلها. ما بعد السؤال العشرين = الوصول للقلعة (الفوز).
export const QUESTION_COUNT = 20
export interface StageTheme {
  name: string
  icon: string
  /** أول سؤال في المرحلة (من صفر) */
  from: number
  /** مضاعف السرعة الأساسية */
  speed: number
  /** المسافة بين صفوف العوائق */
  gap: number
  /** احتمالات نوع الصف: عملات فقط، عائق واحد، عائقان (مسار واحد حر)، صف كامل (قفز أو انزلاق) */
  mix: [number, number, number, number]
  /** أقل عدد صفوف عادية بين صفّين كاملين */
  fullGap: number
  sky: number
  fog: number
  ground: number
  sidewalk: number
  /** لون الإضاءة على المباني والعناصر المرسومة */
  tint: number
  hemi: number
  sun: number
  /** السما: لون أعلاها، ولون السحاب في النور وفي الضل */
  top: number
  cloudLit: number
  cloudShade: number
  /** وزن الليل: فوانيس ونجوم وقلعة ليلية */
  night: number
}
export const STAGES: StageTheme[] = [
  {
    name: 'الصبح', icon: '☀️', from: 0, speed: 1.15, gap: 14, mix: [0.24, 0.36, 0.25, 0.15], fullGap: 2,
    top: 0x2f74cf, cloudLit: 0xffffff, cloudShade: 0xa4b7d2, sky: 0x8cc6f5, fog: 0xf3dcae, ground: 0xb08a66, sidewalk: 0xcfae80, tint: 0xffffff, hemi: 1.5, sun: 1.6, night: 0,
  },
  {
    name: 'العصر', icon: '🌤️', from: 4, speed: 1.4, gap: 13, mix: [0.14, 0.3, 0.34, 0.22], fullGap: 1,
    top: 0x3a78bd, cloudLit: 0xfff4e0, cloudShade: 0xa3aec2, sky: 0x98c3e4, fog: 0xf0d0a0, ground: 0xb08660, sidewalk: 0xcca878, tint: 0xfff0da, hemi: 1.45, sun: 1.5, night: 0,
  },
  {
    name: 'المغرب', icon: '🌇', from: 8, speed: 1.65, gap: 14, mix: [0.06, 0.25, 0.41, 0.28], fullGap: 1,
    top: 0x5a5f98, cloudLit: 0xffbd88, cloudShade: 0x8d6278, sky: 0xefa27c, fog: 0xeeb088, ground: 0xa07a62, sidewalk: 0xc49a76, tint: 0xffcfa6, hemi: 1.3, sun: 1.25, night: 0.25,
  },
  {
    name: 'الليل', icon: '🌙', from: 14, speed: 1.9, gap: 15, mix: [0.03, 0.2, 0.43, 0.34], fullGap: 0,
    top: 0x070d24, cloudLit: 0x66779f, cloudShade: 0x182140, sky: 0x1c2848, fog: 0x2e3a5c, ground: 0x6a6a80, sidewalk: 0x8a8aa0, tint: 0x8a96c8, hemi: 0.95, sun: 0.55, night: 1,
  },
]
export function stageOf(question: number): number {
  let s = 0
  for (let i = 0; i < STAGES.length; i++) if (question >= STAGES[i].from) s = i
  return s
}
// أول سؤال بعد هذه الثواني من الجري، وبعده سؤال كل QUESTION_GAP ثانية جري (وقت السؤال نفسه لا يُحسب).
// لو فات اللاعب الأيقونة، يرجع له نفس السؤال بعد RETRY_GAP ثانية
const FIRST_QUESTION_SECONDS = 8
const QUESTION_GAP = 15
const RETRY_GAP = 8
// الوصول للقلعة: الشارع يقف، والمستر يكمل جري لوحده في نص الطريق ناحية القلعة لحد ما يبعد،
// وبعدها تظهر صور الاحتفال والحوار، وفي الآخر كارت النتيجة
// لحظة ظهور صور الاحتفال (المجسمات تختفي خلفها)
export const FINISH_CARDS_AT = 3.0
// الألعاب النارية تبدأ وهو لسه بيجري ناحية القلعة
export const FIREWORKS_AT = 1.2
// مدة اللقطة كلها قبل كارت النتيجة (الاحتفال ياخد 4.9 ث بعد ما يوصل)
export const WIN_SECONDS = FINISH_CARDS_AT + 4.9
// سرعة جري المستر ناحية القلعة والشارع واقف
const FINISH_RUN_SPEED = 13

export interface GameCallbacks {
  onHud(hud: Hud): void
  onQuestion(index: number): void
  onReward(kind: RewardKind): void
  /** مؤثرات صوتية للأحداث اللي جوه اللعبة نفسها */
  onSound?(kind: SoundKind): void
  /** كارت الشاشة: lost = الصورة وقفت واللعبة متجمدة، back = رجعت، stuck = حاولنا كذا مرة وما رجعتش */
  onGraphics?(state: 'lost' | 'back' | 'stuck'): void
}
export type SoundKind = 'coin' | 'jump' | 'slide' | 'hit' | 'shieldBreak' | 'bump' | 'bell'

export const MAGNET_SECONDS = 10
export const SHIELD_SECONDS = 10
// المغناطيس ما يسحبش عملات من قدام: العملة تتسحب لما توصل لمستوى المدرس (في أي مسار من الثلاثة)،
// يعني لما تبقى على نفس الخط معاه، وتطير له من الجنب (طلب المستخدم 17 ديسمبر)
const MAGNET_REACH = 1.6

export const MAX_LIVES = 3

const LANES = [-2, 0, 2]
const WHITE = new THREE.Color(0xffffff)
// لون الضباب اللي أسفل صورة القلعة النهارية بيتلاشى له
const FOG_DAY = new THREE.Color(0xf3dcae)
// العوائق تظهر أبعد بنحو 3 ثوانٍ من السرعة الحالية (كانت 110): مسافة الظهور وكثافة الضباب وقبة السماء مرتبطة ببعضها
const SPAWN_Z = -155
const DESPAWN_Z = 14
// تعثر الحافة: مدة التمايل، المدة الكلية لظهور محمد علي، والفاصل بين مرتين متتاليتين
const BUMP_STAGGER = 0.8
const BUMP_TOTAL = 2.9
// أول صف عوائق يصل للاعب بعد هذه الثواني من بدء الجري، أي قبل أول سؤال
const FIRST_ROW_SECONDS = 3.0
const BASE_SPEED = 15
// سرعة الانتقال من مضاعف سرعة مرحلة للتالية (لكل ثانية)، فلا تقفز السرعة فجأة
const SPEED_LERP = 0.5
// جوه كل مرحلة السرعة تزيد 3% مع كل سؤال يتجاوب (فالصعوبة بتطلع بالتدريج مش بس عند تغيير المرحلة)
const SPEED_PER_QUESTION = 0.03
// لو صفين كاملين جايين ورا بعض في أقل من الوقت ده، التاني لازم يبقى مظلات (تتزحلق تحتهم بزحلقة واحدة):
// صندوقين ورا بعض محتاجين قفزتين، والقفزة الواحدة 0.68 ث
const DOUBLE_CRATE_MIN_SECONDS = 0.62
// صف العائق الواحد: احتمال يبقى «سلّمة» صندوق ووراه عربية. المسافة بينهم بالوقت مش بالطول
// (0.29 ث = 5 وحدات في سرعة الصبح) عشان النطة من فوق الصندوق تعدّي العربية في أي سرعة
const CRATE_CART_CHANCE = 0.3
const CRATE_CART_SECONDS = 0.29
// أشكال مركبة (من العصر): بتاخد مكان كذا صف ورا بعض
const PATTERN_CHANCE = 0.18
// زقزاق: 3 صفوف ورا بعض، كل صف فيه حارة فاضية واحدة بتتنقل شمال/يمين، والفاصل بينهم بالوقت
const ZIGZAG_SECONDS = 0.75
// تحت وفوق: مظلات بعرض الشارع وبعدها صناديق بعرض الشارع (تتزحلق وتنط ورا بعض)
const UNDER_OVER_SECONDS = 0.75
// الحنطور: جاي عكس المستر في حارة فاضية، أسرع من الشارع بالمقدار ده، والجرس بيضرب قبل ما يوصل بالوقت ده
const HANTOUR_CHANCE = 0.12
const HANTOUR_EXTRA_SPEED = 9
const HANTOUR_BELL_SECONDS = 1.3
// رسمة الحنطور (أمر 018 من شات): صورتين بيتبدلوا عشان الحصان يبان بيجري (لو فضيت القايمة يرجع الشكل المؤقت)
const HANTOUR_FRAMES: string[] = ['world/hantour-1.webp', 'world/hantour-2.webp']
// سرعة تبدّل ألوان السماء والإضاءة بين مراحل اليوم (لكل ثانية؛ ~5 ثوانٍ للانتقال)
const ENV_LERP = 0.7
const INVULN_SECONDS = 2
// كاميرا الجري: قريبة خلف المدرس ليبان كبيرًا وقريبًا من أسفل الشاشة مع بقاء المسارات الثلاثة ظاهرة.
// CAM_HALF_WIDTH نصف العرض الظاهر عند مستوى اللاعب. ارفع CAM_LOOK_Y لينزل المدرس في الكادر.
const CAM_DIST = 8.0
const CAM_HEIGHT = 4.2
const CAM_HALF_WIDTH = 2.9
const CAM_LOOK_Y = 2.0
const CAM_LOOK_Z = -7

// مدة لقطة الإمساك كاملة: سقوط، دخول محمد علي، إمساك وهز، ثم إفلات وخروج
const STUMBLE_SECONDS = 4.8
// لحظة إفلات المدرس داخل لقطة الإمساك (قبلها يرفعه ويهزّه)
const CATCH_RELEASE_AT = 3.9
const clamp01 = (k: number): number => Math.max(0, Math.min(1, k))
const ease = (k: number): number => {
  const c = clamp01(k)
  return c * c * (3 - 2 * c)
}
// النطة من الأرض: أقصى ارتفاع ~1.6، تعدّي الصندوق والمظلة بس مش العربية (1.85).
// العربية تتعدّى بس بنطة من فوق صندوق (السطح 1.0 + 1.6)
const JUMP_VELOCITY = 9.5
const GRAVITY = 28
const SLIDE_SECONDS = 0.7
// أوطى وضع في حركة الزحلقة (نسبة من طول المقطع): بعده بيبدأ يقوم
const SLIDE_LOW = 0.34
// سحبة القفز اللي تيجي وهو لسه في الهوا تتحفظ المدة دي
const JUMP_BUFFER = 0.18
const STAND_HEIGHT = 1.8
const SLIDE_HEIGHT = 0.8

// العالم المفتوح: ميناء الإسكندرية (تالتة ثانوي) ولا القاهرة. بيتغير من Game.setWorld بس
let HARBOR = false
// ضباب البحر أزرق فاتح بدل الرملي بتاع القاهرة
const SEA_HAZE = new THREE.Color(0xc2e4fa)
// سما أصفى وسحاب أخف من القاهرة، زي الصورة المعتمدة (الفهرس = ترتيب ألوان setStage)
const SEA_SKY: Array<[number, THREE.Color, number]> = [
  [1, SEA_HAZE, 0.85],
  [0, new THREE.Color(0x5fb2fb), 0.85],
  [5, new THREE.Color(0x1668dd), 0.85],
  [7, new THREE.Color(0xe3eefb), 0.8],
]

type ObstacleKind = 'crate' | 'barrier' | 'cart' | 'hantour'

interface Obstacle {
  kind: ObstacleKind
  mesh: THREE.Object3D
  depth: number
  /** سرعة زيادة ناحية المستر (الحنطور جاي عكسه) */
  vz?: number
  /** الجرس اتضرب خلاص */
  belled?: boolean
}
interface Coin {
  mesh: THREE.Object3D
  taken: boolean
  spin: number
  /** اتسحبت بالمغناطيس: تطير ناحية المدرس بسرعة متزايدة بدل ما تتحرك مع الشارع */
  pulled: boolean
  pullT: number
}
interface QuestionIcon {
  mesh: THREE.Object3D
  index: number
  /** عدّى من جنب المدرس من غير ما ياخده */
  missed: boolean
}

const OBSTACLE_DEPTH: Record<ObstacleKind, number> = { crate: 1.0, barrier: 0.5, cart: 1.6, hantour: 2.0 }
// ارتفاع العائق الذي يجب القفز فوقه (cart/crate)، وهو نفسه سطح الوقوف فوقه: مقاس من حرف الرسمة اللي فوق
// (الصندوق ~1.05، العربية ~1.83 بعد تكبيرها). المظلة (barrier) إما تنزلق تحتها أو تقفز فوق سقفها (1.15)
const OBSTACLE_HEIGHT: Record<ObstacleKind, number> = {
  crate: 1.0,
  // شبكة الصيد في الميناء أعلى من النطة: زحلقة بس
  get barrier() {
    return HARBOR ? 2.1 : 1.15
  },
  cart: 1.85,
  hantour: 2.6,
}
// العوائق اللي ينفع المستر يقف فوقها لو نزل عليها من فوق (وينط منها تاني كأنها الأرض)
const LANDABLE: Record<ObstacleKind, boolean> = { crate: true, barrier: false, cart: true, hantour: false }
// سماحية الهبوط: لو نازل ورجليه أوطى من السطح بالمقدار ده بيطلع عليه بدل ما يخبط.
// في العربية صغيرة عشان نطة الأرض (1.6) ما توصلش لسطحها (1.85)
const LAND_STEP: Record<ObstacleKind, number> = { crate: 0.4, barrier: 0, cart: 0.2, hantour: 0 }
// سطح الوقوف بيكمل ورا العائق بعد ما يعدّي من تحت المستر (العائق صورة مسطحة والشارع سريع،
// فمن غير كده الوقوف فوقه بياخد جزء من الثانية ومش بيتلحق)
const LAND_TAIL: Record<ObstacleKind, number> = { crate: 0.4, barrier: 0, cart: 0.8, hantour: 0 }

const box = new THREE.BoxGeometry(1, 1, 1)
const sphere = new THREE.SphereGeometry(1, 16, 12)
const materials = new Map<number, THREE.MeshLambertMaterial>()

function mat(color: number): THREE.MeshLambertMaterial {
  let m = materials.get(color)
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color })
    materials.set(color, m)
  }
  return m
}

function part(geo: THREE.BufferGeometry, color: number, sx: number, sy: number, sz: number, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat(color))
  m.scale.set(sx, sy, sz)
  m.position.set(x, y, z)
  return m
}

// ---------- الصور (سبرايت) ----------
const imageLoader = new THREE.ImageLoader()
/** صورة مع إعادة المحاولة. ساعات المتصفح (والذاكرة مليانة) بيقول الصورة وصلت وهي فاضية: دي كمان تتعاد */
const loadImage = (file: string): Promise<HTMLImageElement> =>
  withRetry(async () => {
    // نزلت بدري (preloadHarbor) أو لسه بتنزل: ناخدها هي، من غير طلب تاني
    const img = await (early.get(file) ?? imageLoader.loadAsync(file))
    if (!img.width) {
      early.delete(file)
      throw new Error('empty image')
    }
    return img
  })
/**
 * بيحط الصورة في tex أول ما توصل، وsettled بتتنده مرة واحدة: وصلت، أو فشلت بعد كل المحاولات.
 * لو فشلت بنفضل نحاول في الهدوء، وبتظهر لوحدها أول ما النت يرجع (من غيرها الحيطة سودا والعائق مش باين).
 */
function fillTexture(tex: THREE.Texture, file: string, settled?: () => void): void {
  let rounds = 0
  const attempt = (): void => {
    loadImage(file).then(
      (img) => {
        tex.image = img
        tex.needsUpdate = true
        track(tex, file)
        if (!rounds) settled?.()
      },
      () => {
        if (!rounds) settled?.()
        rounds++
        // النت شغال والصورة لسه بتفشل: ده عطل لازم نعرفه
        if (rounds === 2 && navigator.onLine) logError(`world image failed: ${file}`, 'Game.fillTexture')
        if (rounds < 10) window.setTimeout(attempt, 6000)
      },
    )
  }
  attempt()
}

// ---------- تحميل إسكندرية بدري ----------
/** صور بتنزل في الخلفية قبل ما العالم يتطلب، بنفس الرابط اللي العالم هيطلبه (الموبايل الضعيف: الخفيفة) */
const early = new Map<string, Promise<HTMLImageElement>>()
type HarborCode = typeof import('./harbor')
let earlyCode: Promise<HarborCode> | null = null
/** لو الملف فشل مرة، فيه متصفحات بتفضل معتبراه فاشل لحد ما الصفحة تتفتح من جديد. النسخة التانية ليها رابط مختلف */
const harborCode = (): Promise<HarborCode> =>
  import('./harbor').catch(
    // @ts-expect-error نفس الملف برابط تاني (Vite بيفهم ?again، وTypeScript لأ)
    () => import('./harbor?again') as Promise<HarborCode>,
  )

/** الطالب داس «تالتة ثانوي»: عالمه يبدأ ينزل وهو لسه بيأكد ويكتب اسمه. الفشل هنا ساكت، والعالم بيطلب الناقص تاني عادي */
export function preloadHarbor(): void {
  if (HARBOR || earlyCode) return
  const code = harborCode()
  earlyCode = code
  code.catch(() => {
    if (earlyCode === code) earlyCode = null
  })
  for (const name of HARBOR_FILES) {
    const file = texUrl(assetUrl(`${name}.webp`))
    if (early.has(file)) continue
    const image = imageLoader.loadAsync(file)
    early.set(file, image)
    image.catch(() => {
      if (early.get(file) === image) early.delete(file)
    })
  }
}
/** العالم اتبنى (أو الطالب طلع تانية): مش محتاجين نمسك الصور في الذاكرة */
function dropEarly(): void {
  early.clear()
  earlyCode = null
}
// صور الشارع نفسه: الشارع بيظهر مرة واحدة لما يكملوا، بدل ما يبان أسود وهو بيتجمّع (وقبلها خلفية هادية من styles.css)
const worldFiles: Promise<void>[] = []
function loadNow(url: string, done?: () => void): THREE.Texture {
  const tex = new THREE.Texture()
  fillTexture(tex, texUrl(url), done)
  return tex
}
// صورة طلبها معلّق (لا وصلت ولا فشلت) ما توقفش زرار "ابدأ" للأبد. النت البطيء عادي: طول ما فيه صور بتوصل بنستنى
const STALL_MS = 20_000
let progressAt = 0
function loadWorld(url: string): THREE.Texture {
  let tex!: THREE.Texture
  progressAt = performance.now()
  worldFiles.push(
    new Promise((done) => {
      const watch = window.setInterval(() => {
        if (document.hidden) progressAt = performance.now()
        if (performance.now() - progressAt < STALL_MS) return
        window.clearInterval(watch)
        logError(`load stalled: ${url}`, 'Game.loadWorld')
        done()
      }, 1000)
      tex = loadNow(url, () => {
        progressAt = performance.now()
        window.clearInterval(watch)
        done()
      })
    }),
  )
  return tex
}
// حاجات مش باينة في أول الجولة (قلعة الليل ونور الفوانيس): بتتحمّل في الهدوء بعد ما الشخصيات تخلص، فما تعطّلش زرار ابدأ
const later: Array<() => void> = []
let laterStarted = false
function loadLater(url: string): THREE.Texture {
  const tex = new THREE.Texture()
  const go = (): void => fillTexture(tex, texUrl(url))
  if (laterStarted) go()
  else later.push(go)
  return tex
}
function startLater(): void {
  laterStarted = true
  for (const go of later.splice(0)) go()
}
/** أطول انتظار لموديل شخصية قبل ما اللعبة تفتح من غيره */
const MODEL_WAIT_MS = 45_000
/** أطول انتظار لكود عالم إسكندرية قبل ما نكمّل في القاهرة */
const CODE_WAIT_MS = 45_000
const spriteMaterials = new Map<string, THREE.SpriteMaterial>()

// ملفات world/… وround/… في مجلداتها داخل assets، وغيرها في assets/cairo
const assetUrl = (file: string): string =>
  file.startsWith('world/') || file.startsWith('round/') || file.startsWith('sec3-c1/') ? `/assets/${file}` : `/assets/cairo/${file}`
// العناصر اللي لازم تفضل واضحة بالليل (العملات والأسئلة والفانوس المضيء) لا تتلوّن بإضاءة المرحلة،
// والعوائق تتلوّن نصف تلوين فقط حتى يشوفها اللاعب في الضلمة
const UNTINTED = ['coin.webp', 'question-book.webp', 'round/lantern-glow.webp', 'sec3-c1/stone.webp']
const HALF_TINTED = ['cairo-crate.webp', 'world/cart-new.webp', 'world/awning-red.webp', 'world/awning-teal.webp', 'sec3-c1/barrels.webp', 'sec3-c1/net.webp', 'sec3-c1/cannon.webp']

// soft: شفافية ناعمة تحفظ الظل الملامس للأرض المرسوم داخل الصورة (بدل قص ألفا الحافة)
function spriteMaterial(file: string, soft = false): THREE.SpriteMaterial {
  const key = file + (soft ? '#soft' : '')
  let m = spriteMaterials.get(key)
  if (!m) {
    const tex = file === 'round/lantern-glow.webp' ? loadLater(assetUrl(file)) : loadNow(assetUrl(file))
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    m = new THREE.SpriteMaterial({ map: tex, alphaTest: soft ? 0.03 : 0.35, transparent: soft, depthWrite: !soft })
    spriteMaterials.set(key, m)
  }
  return m
}

// size: ضلع المربع في العالم. bottom: نسبة الفراغ تحت العنصر داخل الصورة (لتلامس الأرض)
function sprite(file: string, size: number, bottom = 0, sizeY = size, soft = false): THREE.Sprite {
  const s = new THREE.Sprite(spriteMaterial(file, soft))
  s.scale.set(size, sizeY, 1)
  s.center.set(0.5, bottom)
  return s
}

// ---------- السماء: نسيج الشمس والسحب (يُرسم بالكود، بلا ملفات) ----------
function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const ctx = c.getContext('2d')
  // الذاكرة خلصت والمتصفح رفض لوحة رسم: نكمّل من غير التوهج بدل ما اللعبة تقع (وزيها القمر والظل)
  if (!ctx) return new THREE.CanvasTexture(c)
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128)
  g.addColorStop(0, 'rgba(255,250,225,1)')
  g.addColorStop(0.12, 'rgba(255,240,190,0.95)')
  g.addColorStop(0.35, 'rgba(255,214,140,0.35)')
  g.addColorStop(1, 'rgba(255,200,120,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 256, 256)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

// قمر بدر: قرص واضح عليه البقع الغامقة، وحواليه هالة خفيفة
function moonTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')
  if (!g) return new THREE.CanvasTexture(c)
  const halo = g.createRadialGradient(128, 128, 34, 128, 128, 128)
  halo.addColorStop(0, 'rgba(190,206,255,0.5)')
  halo.addColorStop(0.3, 'rgba(160,180,240,0.16)')
  halo.addColorStop(1, 'rgba(150,170,230,0)')
  g.fillStyle = halo
  g.fillRect(0, 0, 256, 256)
  g.beginPath()
  g.arc(128, 128, 38, 0, Math.PI * 2)
  g.clip()
  const disc = g.createRadialGradient(118, 116, 4, 128, 128, 40)
  disc.addColorStop(0, '#fffef6')
  disc.addColorStop(0.8, '#ece9dc')
  disc.addColorStop(1, '#c9c9cc')
  g.fillStyle = disc
  g.fillRect(80, 80, 96, 96)
  for (const [x, y, r, a] of [[116, 112, 13, 0.2], [134, 108, 9, 0.17], [143, 121, 10, 0.18], [110, 130, 11, 0.13], [128, 146, 7, 0.12], [150, 138, 6, 0.1]]) {
    const m = g.createRadialGradient(x, y, 0, x, y, r)
    m.addColorStop(0, `rgba(120,124,140,${a * 1.6})`)
    m.addColorStop(0.6, `rgba(120,124,140,${a})`)
    m.addColorStop(1, 'rgba(120,124,140,0)')
    g.fillStyle = m
    g.fillRect(x - r, y - r, r * 2, r * 2)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

// ---------- واجهات المباني ----------
const FACADE_SIZE = 12
const FACADE_COUNT = 19
// الشارع يمتد خلف اللاعب أيضًا ليظهر عند دوران الكاميرا في لقطة الإمساك
const FACADE_START_Z = 42
const PROP_COUNT = 15
const DASH_COUNT = 33
const facadeGeometry = new THREE.PlaneGeometry(FACADE_SIZE, FACADE_SIZE)
const facadeMaterials = new Map<string, THREE.MeshBasicMaterial>()

function facadeMaterial(file: string): THREE.MeshBasicMaterial {
  let m = facadeMaterials.get(file)
  if (!m) {
    const tex = loadWorld(assetUrl(file))
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 8
    m = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5 })
    facadeMaterials.set(file, m)
  }
  return m
}

// ظل ناعم ملامس للأرض (إهليلج متدرج) تحت العناصر
let shadowTex: THREE.CanvasTexture | null = null
function shadowTexture(): THREE.CanvasTexture {
  if (!shadowTex) {
    const c = document.createElement('canvas')
    c.width = c.height = 128
    const ctx = c.getContext('2d')
    if (!ctx) return new THREE.CanvasTexture(c)
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
    g.addColorStop(0, 'rgba(30,15,5,0.75)')
    g.addColorStop(0.55, 'rgba(30,15,5,0.38)')
    g.addColorStop(1, 'rgba(30,15,5,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 128, 128)
    shadowTex = new THREE.CanvasTexture(c)
  }
  return shadowTex
}
const shadowGeometry = new THREE.PlaneGeometry(1, 1)
function buildShadow(w: number, d: number, y = 0.04, opacity = 0.8): THREE.Mesh {
  const m = new THREE.Mesh(
    shadowGeometry,
    new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, opacity }),
  )
  m.rotation.x = -Math.PI / 2
  m.scale.set(w, d, 1)
  m.position.y = y
  return m
}

function buildObstacle(kind: ObstacleKind): THREE.Object3D {
  const g = new THREE.Group()
  // عوائق الميناء: براميل بارود (نط)، مدفع (لف حواليه)، شبكة صيد (زحلقة من تحتها)
  if (HARBOR && kind !== 'hantour') {
    const [file, w, h, shadow] = ({
      crate: ['barrels', 1.8, 1.28, 2.1],
      cart: ['cannon', 2.5, 1.95, 2.9],
      barrier: ['net', 2.15, 2.3, 2.5],
    } as const)[kind]
    g.add(buildShadow(shadow, 1.2, 0.04, 0.85), sprite(`sec3-c1/${file}.webp`, w, 0.01, h, true))
    return g
  }
  if (kind === 'crate') {
    g.add(buildShadow(1.9, 1.3))
    g.add(sprite('cairo-crate.webp', 1.35, 0.082))
  } else if (kind === 'hantour') {
    g.add(buildShadow(3.4, 2.0, 0.04, 0.85))
    if (HANTOUR_FRAMES.length) {
      const frames = HANTOUR_FRAMES.map((f, i) => {
        // الصورة 3:2 والرسمة 85% من ارتفاعها، وحوافرها عند 3.3% من تحت
        const s = sprite(f, 5.0, 0.033, 5.0 * (2 / 3), true)
        s.visible = i === 0
        g.add(s)
        return s
      })
      g.userData.frames = frames
    } else {
      // شكل مؤقت لحد رسمة شات: العربية الخشب أكبر وأعلى ولونها أغمق
      const s = sprite('world/cart-new.webp', 3.9, 0.06, 2.6, true)
      s.material = s.material.clone()
      s.material.color.setRGB(0.85, 0.62, 0.55)
      g.add(s)
      g.userData.bob = s
    }
  } else if (kind === 'cart') {
    // عربة المرجع الجديدة بظلها المرسوم تحتها (نسبة الصورة 1.5:1)
    g.add(buildShadow(3.3, 1.5, 0.04, 0.85))
    g.add(sprite('world/cart-new.webp', 3.0, 0.06, 2.0, true))
  } else {
    // المظلة بقوائمها: ارتفاعها يترك فتحة انزلاق حوالي 0.9 تحتها
    g.add(buildShadow(2.6, 1.0))
    g.add(sprite(`world/awning-${Math.random() < 0.5 ? 'red' : 'teal'}.webp`, 2.5, 0.01, 1.25))
  }
  return g
}

function buildProp(file: string): THREE.Object3D {
  const g = new THREE.Group()
  if (file === 'world/copper-stall.webp') {
    g.add(buildShadow(3.2, 1.2))
    g.add(sprite(file, 2.9, 0.03, 1.95, true))
  } else {
    g.add(buildShadow(1.8, 1.0))
    g.add(sprite(file, file === 'cairo-palm.webp' ? 2.6 : 2.4, 0.008))
  }
  return g
}

function buildCoin(): THREE.Object3D {
  const g = new THREE.Group()
  g.add(sprite('coin.webp', 0.95))
  // ظل صغير على الأرض أسفل العملة المرفوعة (ارتفاعها 1.1)
  g.add(buildShadow(0.7, 0.5, -1.07, 0.55))
  return g
}

function buildQuestionIcon(): THREE.Object3D {
  const g = new THREE.Group()
  const glow = new THREE.Mesh(sphere, new THREE.MeshBasicMaterial({ color: 0xfff1a8, transparent: true, opacity: 0.3, depthWrite: false }))
  glow.scale.set(1.1, 1.1, 1.1)
  g.add(glow)
  g.add(HARBOR ? sprite('sec3-c1/stone.webp', 1.4, 0.5, 1.85, true) : sprite('question-book.webp', 1.7))
  return g
}

/** لو الصورة فضلت واقفة المدة دي والطالب مستني، تتسجل كعطل */
const LOST_LOG_MS = 30000

export class Game {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(70, 0.56, 0.1, 280)
  private player: Rig = buildTeacher()
  private ali: Rig = buildAli()
  // مراحل ظهور محمد علي: intro (يلوّح بقبضته قبل الانطلاق)، chase (يجري خلفنا ويتخلّف حتى يخرج من الكادر)،
  // gone (خارج الكادر)، arrive/grab/leave (لقطة الإمساك)
  private aliMode: 'intro' | 'chase' | 'gone' | 'arrive' | 'grab' | 'leave' | 'bump' = 'intro'
  private aliT = 0
  private catchPhi = 0
  // موديل محمد علي الحقيقي (FBX من Mixamo، ملوّن من التصميم المعتمد). إلى أن يكتمل تحميله
  // يبقى المجسم المبني بالكود ظاهرًا، وبعده نخفيه ونمرّر حركته (الموضع والاتجاه) للموديل
  private aliModel: MixamoCharacter | null = null
  // موديل المدرس الحقيقي: نفس الفكرة؛ المجسم المبني بالكود يتولى المنطق (الموضع والسقوط والانزلاق)
  private playerModel: MixamoCharacter | null = null
  private playerAnim = ''
  // اللي لسه ما خلصش تحميل (ينجح أو يفشل): الشخصيتين وصور الشارع؛ زر البدء ينتظر صفرها
  private pendingModels = 3
  private showWorld(): void {
    // السنة اتغيرت والعالم الأول لسه بينزل: الجديد هو اللي هيظهّر الشارع لما يكمل
    if (this.worldJob === 1) this.container.classList.add('ready')
    this.modelDone()
  }
  private modelDone(): void {
    this.pendingModels = Math.max(0, this.pendingModels - 1)
    if (this.pendingModels === 0) startLater()
    this.emit(true)
    if (this.pendingModels === 0) for (const fn of this.onLoaded.splice(0)) fn()
  }
  private disposed = false
  // يحمّل شخصية ويركّبها. لو النت قطع (أو جزء منها وقع) اللعبة بتفتح بالشكل البديل، ونفضل نحاول في الخلفية
  // لحد ما تكمل، فتتبدّل لوحدها. المحاولات دي وإحنا برّه الجري بس، عشان تجهيز الموديل ما يقطّعش اللعب.
  // العطل بيتسجل لو فضل واقع بعد كذا محاولة والنت شغال، يعني مش مجرد قطع لحظة.
  private loadModel(name: string, opts: MixamoOptions, attach: (m: MixamoCharacter) => void): void {
    const MAX_TRIES = 8
    const LOG_AT = 4
    let tries = 0
    let best = Infinity
    const attempt = async (): Promise<void> => {
      tries++
      let problem: string
      try {
        const m = await loadMixamoCharacter({ ...opts })
        if (this.disposed) return
        if (m.missing.length < best) {
          best = m.missing.length
          attach(m)
        }
        if (!m.missing.length) return
        problem = 'missing ' + m.missing.join(', ')
      } catch (e) {
        problem = String((e as Error)?.message ?? e)
      }
      console.warn(`${name} model failed (try ${tries})`, problem)
      if (tries === LOG_AT) logError(`${name} model failed: ${problem}`, 'Game.loadModels')
      if (tries < MAX_TRIES) window.setTimeout(again, 4000)
    }
    const again = (): void => {
      if (this.disposed) return
      const idle = this.phase === 'ready' || this.phase === 'over' || this.phase === 'complete'
      if (!idle || !navigator.onLine) window.setTimeout(again, 1500)
      else void attempt()
    }
    // طلب معلّق من غير ما يفشل: نفتح بالشكل البديل، ولما الموديل يوصل بيركب لوحده
    let settled = false
    const stalled = visibleWait(MODEL_WAIT_MS).then(() => {
      if (!settled && !this.disposed) logError(`load stalled: ${name}`, 'Game.loadModels')
    })
    void Promise.race([attempt(), stalled]).finally(() => {
      settled = true
      this.modelDone()
    })
  }
  private fillLight = new THREE.DirectionalLight(0xfff2e0, 0)
  private introTurn = Math.PI
  private introW = 1
  private skyGroup = new THREE.Group()
  private skyMat!: THREE.ShaderMaterial
  private clouds!: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>
  private raf = 0
  private last = 0
  private resizeObserver: ResizeObserver

  private obstacles: Obstacle[] = []
  private coinsList: Coin[] = []
  private questionIcons: QuestionIcon[] = []
  private scenery: THREE.Object3D[] = []
  private props: THREE.Object3D[] = []
  private dashes: THREE.Object3D | null = null

  private phase: Phase = 'ready'
  private lives = MAX_LIVES
  private coinCount = 0
  private countdown = 3
  private countdownT = 0
  private tutorial: Tutorial | null = null
  private rowDistance = 0
  private quietRows = 0
  private look: { fez: string | null; trail: string | null } = { fez: null, trail: null }
  private trail = new Trail(this.scene)

  // الأسئلة: answered = عدد اللي اتحلّت، وهو كمان رقم السؤال التالي. أيقونة واحدة فقط في الشارع في أي وقت.
  // qClock = ثواني الجري من آخر سؤال (أو من البداية)، والسؤال التالي يوصل للمدرس عند qDue
  private answered = 0
  private iconOut = false
  private qClock = 0
  private qDue = FIRST_QUESTION_SECONDS
  private stageIndex = 0
  // مضاعف السرعة الحالي (يقترب تدريجيًا من مضاعف المرحلة)
  private speedMult = STAGES[0].speed
  // صفوف عادية من آخر صف كامل، وعدد الصفوف الكاملة المتتالية
  private rowsSinceFull = 99
  private fullStreak = 0
  private lastFullKind: ObstacleKind = 'barrier'
  // المحاولة الإضافية كمكافأة مرة واحدة فقط في الجولة
  private lifeGiven = false
  private finishT = 0
  // مكان المستر وهو بيجري ناحية القلعة في لقطة الوصول
  private finishZ = 0

  private groundMat = new THREE.MeshLambertMaterial({ color: STAGES[0].ground })
  private sidewalkMat = new THREE.MeshLambertMaterial({ color: STAGES[0].sidewalk })
  // ألوان البيئة الحالية والمستهدفة: سماء، ضباب، أرض، رصيف، إضاءة العناصر
  private envCurrent = [0, 1, 2, 3, 4, 5, 6, 7].map(() => new THREE.Color())
  private envTarget = [0, 1, 2, 3, 4, 5, 6, 7].map(() => new THREE.Color())
  // قيم البيئة الرقمية الحالية والمستهدفة: شدة الإضاءة العامة، الشمس، وزن الليل
  private envNum = { hemi: STAGES[0].hemi, sun: STAGES[0].sun, night: 0 }
  private envNumTarget = { hemi: STAGES[0].hemi, sun: STAGES[0].sun, night: 0 }
  private hemiLight = new THREE.HemisphereLight(0xfff4dc, 0x9a7c5a, 1.5)
  private sunLight = new THREE.DirectionalLight(0xfff1cf, 1.6)
  private moon!: THREE.Sprite
  private stars!: THREE.Points
  private backdropNight: THREE.Mesh | null = null
  private lanterns: THREE.Object3D[] = []
  private lanternHaloMat = new THREE.SpriteMaterial({
    map: glowTexture(),
    color: 0xffa040,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
  })

  private lane = 1
  private x = 0
  private y = 0
  private vy = 0
  /** ارتفاع الأرض تحت المستر دلوقتي: 0 أو سطح صندوق/عربية واقف فوقه */
  private ground = 0
  private slideT = 0
  /** مكان حركة الزحلقة (0..1). من slideT مش من وقت المقطع: لو سحب لتحت تاني وهو بيتزحلق يفضل نازل، بدل ما المقطع يخلص ويتجمّد واقف */
  private slideAnim = 0
  private slideFloor = 0
  private jumpBuffer = 0
  private invuln = 0
  private magnetT = 0
  private shieldT = 0
  private shieldMesh: THREE.Mesh
  private stumbleT = 0
  private stumbleDur = 0.8
  private catching = false
  private hang = 0
  private speedFactor = 1
  private runPhase = 0

  private lastHud = ''
  private touchStart: { id: number; x: number; y: number; fired: boolean } | null = null

  /** first: كارت الشاشة مفتوح جاهز (openRenderer)، عشان لو المتصفح رفض نقول للطالب بدل ما الصفحة تقع */
  constructor(private container: HTMLElement, first: THREE.WebGLRenderer, private cb: GameCallbacks, private world: World = 'cairo') {
    this.renderer = this.setUp(first)
    container.appendChild(this.renderer.domElement)
    window.addEventListener('pagehide', this.onPageHide)

    this.scene.background = new THREE.Color(0x8fd0ff)
    this.scene.fog = new THREE.Fog(0xf3dcae, 60, 175)
    this.scene.add(this.hemiLight)
    this.sunLight.position.set(-6, 14, 8)
    this.scene.add(this.sunLight)

    this.scene.add(this.playerShadow)
    this.openWorld()
    this.buildSky()
    void Promise.all(worldFiles).then(() => this.showWorld())
    this.scene.add(this.fillLight, this.fillLight.target)
    this.scene.add(this.player.root)
    this.scene.add(this.ali.root)
    const base = import.meta.env.BASE_URL
    this.loadModel('ali', {
      model: `${base}assets/models/ali/ali.bin`,
      animations: {
        run: `${base}assets/models/anims/run.json`,
        idle: `${base}assets/models/anims/idle.json`,
        angry: `${base}assets/models/anims/ali-angry.json`,
      },
      frontImage: `${base}assets/models/ali/front.webp`,
      backImage: `${base}assets/models/ali/back.webp`,
      face: { src: `${base}assets/models/ali/face.webp`, offset: [312, 0], figureBox: [28, 32, 996, 1502] },
      height: 2.3,
    }, (m) => {
      if (this.aliModel) this.scene.remove(this.aliModel.root)
      this.aliModel = m
      this.scene.add(m.root)
      this.ali.body.visible = false
      m.play('idle', 0)
    })
    this.loadModel('teacher', {
      model: `${base}assets/models/teacher/teacher.bin`,
      uvTexture: `${base}assets/models/teacher/body-uv.webp`,
      animations: {
        run: `${base}assets/models/anims/run.json`,
        idle: `${base}assets/models/anims/idle.json`,
        jump: `${base}assets/models/anims/jump.json`,
        slide: `${base}assets/models/anims/slide.json`,
        trip: `${base}assets/models/anims/trip.json`,
      },
      noLift: ['jump'],
      frontImage: `${base}assets/models/teacher/front.webp`,
      backImage: `${base}assets/models/teacher/back.webp`,
      face: { src: `${base}assets/models/teacher/face.webp`, offset: [312, 0], figureBox: [50, 32, 972, 1502] },
      hands: {
        model: `${base}assets/models/teacher/hand.glb`,
        front: `${base}assets/models/teacher/hand-front.webp`,
        back: `${base}assets/models/teacher/hand-back.webp`,
      },
      body: {
        front: `${base}assets/models/teacher/body-front.webp`,
        back: `${base}assets/models/teacher/body-back.webp`,
        feet: 0.9229,
        scaleH: 1.0036,
        aspect: 2048 / 3072,
      },
      head: {
        model: `${base}assets/models/teacher/head.glb`,
        front: `${base}assets/models/teacher/head-front.webp`,
        back: `${base}assets/models/teacher/head-back.webp`,
        left: `${base}assets/models/teacher/head-left.webp`,
        right: `${base}assets/models/teacher/head-right.webp`,
      },
      height: 2.15,
    }, (m) => {
      if (this.playerModel) this.scene.remove(this.playerModel.root)
      this.playerModel = m
      this.playerAnim = '' // عشان الحركة الحالية تبدأ على الموديل الجديد
      this.scene.add(m.root)
      this.player.body.visible = false
      m.play('idle', 0)
      setFez(m.root.getObjectByName('head-hd'), this.look.fez)
    })
    // كرة الدرع: شفافة سماوية بقطر يناسب طول المدرس مع هامش صغير
    this.shieldMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1.3, 24, 18),
      new THREE.MeshBasicMaterial({ color: 0x7fd8ff, transparent: true, opacity: 0.28, depthWrite: false }),
    )
    this.shieldMesh.position.y = 1.05
    this.shieldMesh.visible = false
    this.player.root.add(this.shieldMesh)

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)
    this.resize()

    container.addEventListener('pointerdown', this.onPointerDown)
    container.addEventListener('pointermove', this.onPointerMove)
    container.addEventListener('pointerup', this.onPointerEnd)
    container.addEventListener('pointercancel', this.onPointerEnd)
    window.addEventListener('keydown', this.onKey)

    this.reset()
    this.last = performance.now()
    this.raf = requestAnimationFrame(this.frame)
  }

  // ---------- رجوع الصورة لو الموبايل سحب كارت الشاشة ----------
  // الموبايل ساعات بيسحب كارت الشاشة من الصفحة (الذاكرة اتملت، أو الطالب راح لتطبيق تاني). اللعبة بتتجمد
  // لحد ما الصورة ترجع: المتصفح بيرجّعها لوحده غالبًا، ولو اتأخر بنعمل واحدة جديدة مكانها (كل الصور
  // والمجسمات لسه في الذاكرة العادية، فمفيش تحميل من النت ولا الجولة بتضيع).
  private lost = false
  private lostTimer = 0
  private lostInfo = { at: 0, phase: 'ready' as Phase, seen: false }

  private setUp(r: THREE.WebGLRenderer): THREE.WebGLRenderer {
    r.setPixelRatio(pixelRatio())
    r.domElement.style.display = 'block'
    r.domElement.style.touchAction = 'none'
    r.domElement.addEventListener('webglcontextlost', this.onLost)
    r.domElement.addEventListener('webglcontextrestored', this.onRestored)
    return r
  }
  private dropRenderer(): void {
    const el = this.renderer.domElement
    el.removeEventListener('webglcontextlost', this.onLost)
    el.removeEventListener('webglcontextrestored', this.onRestored)
    this.renderer.dispose()
    // يسيب الذاكرة حالًا، بدل ما المتصفح يفضل ماسكها لحد ما ينضّف
    if (!this.renderer.getContext().isContextLost()) this.renderer.forceContextLoss()
    el.remove()
  }

  private onLost = (e: Event): void => {
    // من غير preventDefault المتصفح ما بيرجّعش الصورة
    e.preventDefault()
    if (this.lost || this.disposed) return
    this.lost = true
    this.lostInfo = { at: performance.now(), phase: this.phase, seen: !wasAway() }
    this.lostSeconds = 0
    if (this.lostInfo.seen) noteLoss()
    this.cb.onGraphics?.('lost')
    // الوقت بيتحسب والصفحة ظاهرة بس: وهي مخفية المتصفح مش هيدّينا كارت الشاشة أصلًا
    const STEP = 250
    let next = 1500
    let waited = 0
    let tries = 0
    window.clearInterval(this.lostTimer)
    this.lostTimer = window.setInterval(() => {
      if (document.hidden) return
      waited += STEP
      this.lostSeconds = waited / 1000
      if (waited >= LOST_LOG_MS) this.logLost()
      if (waited < next) return
      tries++
      next = waited + (tries < 4 ? 1500 : 4000)
      if (this.rebuildRenderer() && this.graphicsBack('rebuilt')) return
      // المتصفح ساعات بيرفض لحد دقيقتين بعد الوقفة: بنقول للطالب يستنى، والمحاولات مكمّلة والجولة محفوظة
      if (tries === 4) this.cb.onGraphics?.('stuck')
    }, STEP)
  }

  private onRestored = (): void => {
    if (!this.lost || this.disposed) return
    this.renderer.setPixelRatio(pixelRatio())
    this.graphicsBack('restored')
  }

  private rebuildRenderer(): boolean {
    const r = openRenderer()
    if (!r) return false
    this.dropRenderer()
    this.renderer = this.setUp(r)
    this.container.appendChild(r.domElement)
    return true
  }

  /** false لو كارت الشاشة اتسحب تاني وإحنا بنرسم: لسه واقفين، والمحاولات مكمّلة */
  private graphicsBack(how: string): boolean {
    this.resize()
    // أول رسمة بترفع كل الصور لكارت الشاشة وبتاخد وقت: تخلص قبل ما الجري يكمّل
    this.renderer.render(this.scene, this.camera)
    if (this.renderer.getContext().isContextLost()) return false
    window.clearInterval(this.lostTimer)
    this.lost = false
    this.last = performance.now()
    const { at, phase, seen } = this.lostInfo
    // لو حصل والطالب برّه اللعبة أو لسه راجع لها، فمش عطل (وبيلاقيها واقفة على شاشة الإيقاف أصلًا)
    if (seen) logError('webgl recovered', `${phase} ${how} ${((this.last - at) / 1000).toFixed(1)}s ${this.screenInfo()}`)
    this.cb.onGraphics?.('back')
    return true
  }

  private screenInfo(): string {
    const mem = (navigator as { deviceMemory?: number }).deviceMemory
    return `${innerWidth}x${innerHeight}@${devicePixelRatio.toFixed(2)} L${gfxLevel()}${mem ? ` ${mem}GB` : ''}`
  }
  /** ثواني الوقفة والطالب فاتح اللعبة */
  private lostSeconds = 0
  private lostLogged = false
  private logLost(): void {
    if (this.lostLogged) return
    this.lostLogged = true
    logError('webgl context lost', `${this.lostInfo.phase} ${this.lostSeconds}s${this.lostInfo.seen ? '' : ' away'} ${this.screenInfo()}`)
  }
  // الطالب قفل اللعبة والصورة لسه واقفة: لو استنى ومارجعتش ده عطل لازم نعرفه، ولو خرج في لحظتها نسجلها لوحدها
  private onPageHide = (): void => {
    if (!this.lost) return
    if (this.lostSeconds >= 5) this.logLost()
    else if (this.lostInfo.seen) logError('webgl left early', `${this.lostInfo.phase} ${this.lostSeconds}s ${this.screenInfo()}`)
  }

  dispose(): void {
    this.disposed = true
    window.clearInterval(this.lostTimer)
    window.removeEventListener('pagehide', this.onPageHide)
    cancelAnimationFrame(this.raf)
    this.resizeObserver.disconnect()
    this.container.removeEventListener('pointerdown', this.onPointerDown)
    this.container.removeEventListener('pointermove', this.onPointerMove)
    this.container.removeEventListener('pointerup', this.onPointerEnd)
    this.container.removeEventListener('pointercancel', this.onPointerEnd)
    window.removeEventListener('keydown', this.onKey)
    this.dropRenderer()
  }

  /** الرجوع لشاشة البداية (من كارت النتيجة أو من الإيقاف) */
  /** حاجات المحل اللي الطالب لابسها (الطربوش والأثر) */
  setLook(look: { fez?: string | null; trail?: string | null }): void {
    this.look = { fez: look.fez ?? null, trail: look.trail ?? null }
    setFez(this.playerModel?.root.getObjectByName('head-hd'), this.look.fez)
    this.trail.set(this.look.trail)
  }

  /** العالم والشخصيات كملوا تحميل، وينفع نجري. بيتسأل مباشرة بعد setWorld، قبل ما hud.loading يوصل للواجهة */
  get loaded(): boolean {
    return this.pendingModels === 0
  }
  private onLoaded: Array<() => void> = []
  /** بينده مرة واحدة لما التحميل يكمل. ما نعتمدش على تغيّر hud.loading: لو كل حاجة نزلت بدري بتفتح وتقفل في نفس اللحظة */
  whenLoaded(fn: () => void): void {
    if (this.loaded) fn()
    else this.onLoaded.push(fn)
  }

  toMenu(): void {
    this.reset()
    this.paused = false
    this.emit(true)
  }

  start(): void {
    this.reset()
    this.paused = false
    this.phase = 'countdown'
    this.countdown = 3
    this.countdownT = 0
    this.emit(true)
  }

  /** الديمو: نفس الشارع، بس الحاجات فيه مرصوصة بترتيب الدروس (tutorial.ts) ومن غير عد 3-2-1 */
  startTutorial(): void {
    this.reset()
    for (const o of this.obstacles) this.scene.remove(o.mesh)
    for (const c of this.coinsList) this.scene.remove(c.mesh)
    this.obstacles = []
    this.coinsList = []
    this.tutorial = new Tutorial()
    this.speedMult = TUTORIAL_SPEED
    this.addObstacle('cart', MID_LANE, STOPS.lanes.z)
    this.addCoins(MID_LANE, STOPS.coins.z, 6)
    for (let l = 0; l < 3; l++) {
      this.addObstacle('crate', l, STOPS.jump.z)
      this.addObstacle('barrier', l, STOPS.slide.z)
    }
    this.addQuestionIcon(0, ICON_LANE, STOPS.question.z)
    this.paused = false
    this.phase = 'running'
    // محمد علي وراه من أول لحظة وبيزعق، زي خبطة الحافة
    this.aliMode = 'chase'
    this.aliT = 0
    this.startBump(1, false)
    this.emit(true)
  }

  /**
   * نهاية السؤال المفتوح. النقاط تحسبها الواجهة (100 + لحد 50 على السرعة)؛ هنا المكافأة والمحاولات فقط.
   * الإجابة الخاطئة أو انتهاء المهلة لا تخصم محاولة: لا نقاط ولا مكافأة ويكمل الجري.
   * بعد السؤال الأخير: لقطة الوصول للقلعة بدل الجري.
   */
  answerQuestion(correct: boolean): void {
    if (this.phase !== 'question') return
    if (this.tutorial) {
      // سؤال الديمو: الهدية بتظهر في كل الأحوال عشان الطالب يشوفها
      this.tutorial.answered()
      this.magnetT = MAGNET_SECONDS
      this.cb.onReward('magnet')
      this.phase = 'running'
      this.speedFactor = 0.6
      this.emit(true)
      return
    }
    this.answered += 1
    this.qClock = 0
    this.qDue = QUESTION_GAP
    if (this.answered >= QUESTION_COUNT) {
      this.startFinish()
      return
    }
    if (correct) this.giveReward()
    const stage = stageOf(this.answered)
    if (stage !== this.stageIndex) this.setStage(stage, false)
    this.phase = 'running'
    this.speedFactor = 0.6
    this.emit(true)
  }

  // الوصول للقلعة: الطريق يفضى من العوائق والشارع يقف، والمستر يجري لوحده في نص الطريق ناحية القلعة
  private startFinish(): void {
    this.endBump()
    for (const o of this.obstacles) this.scene.remove(o.mesh)
    this.obstacles = []
    for (const q of this.questionIcons) this.scene.remove(q.mesh)
    this.questionIcons = []
    this.iconOut = false
    this.slideT = 0
    this.jumpBuffer = 0
    this.magnetT = 0
    this.shieldT = 0
    this.lane = 1
    this.phase = 'finish'
    this.finishT = 0
    this.finishZ = 0
    this.emit(true)
  }

  // سقطة عادية قصيرة تخصم محاولة. إذا نفدت المحاولات يمسك محمد علي بالمدرس (لقطة الإمساك) ثم تنتهي الجولة
  private takeCoin(): void {
    this.coinCount += 1
    this.cb.onSound?.('coin')
  }

  private startStumble(): void {
    this.cb.onSound?.('hit')
    this.endBump()
    this.catching = this.lives <= 0
    // السقطة العادية: وقوع (0.4 ث) ثم استلقاء قصير ثم قيام والعودة للجري
    this.stumbleDur = this.catching ? STUMBLE_SECONDS : 1.05
    this.phase = 'stumble'
    this.stumbleT = 0
    this.slideT = 0
    if (this.catching) {
      this.aliMode = 'arrive'
      this.aliT = 0
    }
    this.emit(true)
  }

  // سحب عشوائي بالتساوي بين المغناطيس والدرع، ومعهما المحاولة الإضافية لو الرصيد ناقص ولم تُعطَ في الجولة
  private giveReward(): void {
    const pool: RewardKind[] = ['magnet', 'shield']
    if (this.lives < MAX_LIVES && !this.lifeGiven) pool.push('life')
    const kind = pool[Math.floor(Math.random() * pool.length)]
    if (kind === 'magnet') this.magnetT = MAGNET_SECONDS
    else if (kind === 'life') {
      this.lives = Math.min(MAX_LIVES, this.lives + 1)
      this.lifeGiven = true
    } else this.shieldT = SHIELD_SECONDS
    this.cb.onReward(kind)
  }

  // ---------- مراحل اليوم: سماء وضباب وإضاءة وليل ----------
  private setStage(index: number, instant: boolean): void {
    this.stageIndex = index
    const t = STAGES[index]
    ;[t.sky, t.fog, t.ground, t.sidewalk, t.tint, t.top, t.cloudLit, t.cloudShade].forEach((c, i) => {
      this.envTarget[i].set(c)
      if (HARBOR) for (const [k, col, w] of SEA_SKY) if (k === i) this.envTarget[i].lerp(col, w * (1 - t.night) * (index < 2 ? 1 : 0.35))
      if (instant) this.envCurrent[i].copy(this.envTarget[i])
    })
    this.envNumTarget = { hemi: t.hemi, sun: t.sun, night: t.night }
    if (instant) {
      this.envNum = { ...this.envNumTarget }
      this.speedMult = t.speed
      this.applyEnv()
    }
  }

  private updateEnv(dt: number): void {
    const k = Math.min(1, dt * ENV_LERP)
    for (let i = 0; i < this.envCurrent.length; i++) this.envCurrent[i].lerp(this.envTarget[i], k)
    const n = this.envNum
    const nt = this.envNumTarget
    n.hemi += (nt.hemi - n.hemi) * k
    n.sun += (nt.sun - n.sun) * k
    n.night += (nt.night - n.night) * k
    if (Math.abs(nt.night - n.night) < 0.002) n.night = nt.night
    this.applyEnv()
    this.driftClouds(dt)
  }

  private applyEnv(): void {
    const [sky, fog, ground, sidewalk, tint] = this.envCurrent
    const night = this.envNum.night
    ;(this.scene.background as THREE.Color).copy(sky)
    ;(this.scene.fog as THREE.Fog).color.copy(fog)
    // الأرض تاخد لونها من المرحلة بخفة نهارًا، وبوضوح أكتر بالليل حتى تغمق
    const keep = 0.78 - 0.3 * night
    this.groundMat.color.copy(ground).lerp(WHITE, keep)
    this.sidewalkMat.color.copy(sidewalk).lerp(WHITE, keep)
    this.hemiLight.intensity = this.envNum.hemi
    this.hemiLight.color.setRGB(1, 0.96, 0.86).multiply(tint)
    this.sunLight.intensity = this.envNum.sun
    this.sunLight.color.setRGB(1, 0.95, 0.81).multiply(tint)
    // المباني والعناصر المرسومة غير متأثرة بالإضاءة (صور)، فنلوّنها بلون إضاءة المرحلة
    for (const m of facadeMaterials.values()) m.color.copy(tint)
    this.harbor?.setTint(tint, fog, night)
    for (const [key, m] of spriteMaterials) {
      const file = key.replace('#soft', '')
      if (UNTINTED.includes(file)) continue
      m.color.copy(tint)
      if (HALF_TINTED.includes(file)) m.color.lerp(WHITE, 0.45)
    }
    // القلعة: نسخة النهار تاخد لون الضباب عند أسفلها (أسفل الصورة بلون ضباب الصبح #F3DCAE)،
    // ونسخة الليل تظهر فوقها تدريجيًا
    if (this.backdrop) {
      const m = this.backdrop.material as THREE.MeshBasicMaterial
      m.color.setRGB(Math.min(1, fog.r / FOG_DAY.r), Math.min(1, fog.g / FOG_DAY.g), Math.min(1, fog.b / FOG_DAY.b))
      this.backdrop.visible = night < 0.999
    }
    if (this.backdropNight) {
      const m = this.backdropNight.material as THREE.MeshBasicMaterial
      m.opacity = night
      this.backdropNight.visible = night > 0.001
    }
    const lanternOn = clamp01((night - 0.15) / 0.5)
    this.lanternHaloMat.opacity = 0.75 * lanternOn
    for (const l of this.lanterns) l.visible = lanternOn > 0.01
    if (this.stars) {
      ;(this.stars.material as THREE.PointsMaterial).opacity = clamp01((night - 0.5) / 0.5)
      this.stars.visible = night > 0.5
    }
    this.applySkyColors()
  }

  // ---------- السماء ----------
  // قبة بتدرج لوني (أغمق فوق، ولون الضباب عند الأفق ليذوب مع المباني البعيدة) وفيها الشمس وهالتها،
  // وفوقها قبة سحاب: صورة واحدة لسحاب محسوب بحجمه (src/dev/clouds.ts)، بتتلوّن حسب وقت اليوم وبتتحرك ببطء.
  private buildSky(): void {
    const sun = { sunDir: { value: new THREE.Vector3(0, 0.4, -1) }, sunColor: { value: new THREE.Color(1, 1, 1) }, sunPower: { value: 1 } }
    const horizon = { value: new THREE.Color(0xf3dcae) }
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { top: { value: new THREE.Color(0x2f74cf) }, mid: { value: new THREE.Color(0x8cc6f5) }, horizon, ...sun },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 top; uniform vec3 mid; uniform vec3 horizon;
        uniform vec3 sunDir; uniform vec3 sunColor; uniform float sunPower;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 c = mix(horizon, mid, smoothstep(0.0, 0.2, h));
          c = mix(c, top, smoothstep(0.12, 0.72, h));
          // هالة الشمس بتخف كل ما نبعد عنها، والقرص نفسه صغير وواضح
          float s = max(dot(d, sunDir), 0.0);
          c += sunColor * sunPower * (0.1 * pow(s, 7.0) + 0.22 * pow(s, 50.0) + 0.45 * pow(s, 420.0));
          c = mix(c, sunColor * 0.25 + 0.95, sunPower * smoothstep(0.9988, 0.9993, s));
          gl_FragColor = vec4(min(c, vec3(1.0)), 1.0);
          #include <colorspace_fragment>
        }`,
    })
    const dome = new THREE.Mesh(new THREE.SphereGeometry(215, 32, 16), this.skyMat)
    dome.renderOrder = -10
    this.skyGroup.add(dome)

    // السحاب: من الأفق لحد 60 درجة. الصورة بتغطي النص اللي قدامنا، وبتتعكس ورانا
    const map = loadWorld('/assets/world/clouds.webp')
    map.wrapS = THREE.MirroredRepeatWrapping
    this.clouds = new THREE.Mesh(
      new THREE.SphereGeometry(210, 48, 10, 0, Math.PI * 2, Math.PI / 6, Math.PI / 3),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        transparent: true,
        fog: false,
        uniforms: {
          map: { value: map },
          lit: { value: new THREE.Color(0xffffff) },
          shade: { value: new THREE.Color(0xa4b7d2) },
          opacity: { value: 1 },
          horizon,
          ...sun,
        },
        vertexShader: `
          varying vec2 vUv2;
          varying vec3 vDir;
          void main() {
            vUv2 = vec2(0.5 - (uv.x - 0.75) * 2.0, uv.y);
            vDir = mat3(modelMatrix) * position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: `
          uniform sampler2D map;
          uniform vec3 lit; uniform vec3 shade; uniform vec3 horizon; uniform float opacity;
          uniform vec3 sunDir; uniform vec3 sunColor; uniform float sunPower;
          varying vec2 vUv2;
          varying vec3 vDir;
          void main() {
            vec4 t = texture2D(map, vUv2);
            float a = t.g * opacity;
            if (a < 0.004) discard;
            vec3 c = mix(shade, lit, smoothstep(0.2, 0.92, t.r));
            // أطراف السحابة القريبة من الشمس بتنوّر
            float s = max(dot(normalize(vDir), sunDir), 0.0);
            c += sunColor * sunPower * pow(s, 14.0) * (0.5 - 0.38 * t.g);
            c = mix(horizon, c, 0.25 + 0.75 * smoothstep(0.0, 0.3, vUv2.y));
            gl_FragColor = vec4(min(c, vec3(1.0)), a);
            #include <colorspace_fragment>
          }`,
      }),
    )
    this.clouds.renderOrder = -8
    this.skyGroup.add(this.clouds)

    this.moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTexture(), depthWrite: false, fog: false, transparent: true, opacity: 0 }))
    this.moon.scale.set(40, 40, 1)
    this.moon.position.set(-24, 63, -128)
    this.moon.renderOrder = -8.5
    this.moon.visible = false
    this.skyGroup.add(this.moon)

    // نجوم الليل: نقاط ثابتة على نصف القبة العلوي، تظهر تدريجيًا مع الليل
    const starPos: number[] = []
    for (let i = 0; i < 260; i++) {
      const a = Math.sin(i * 12.9898) * 43758.5453
      const b = Math.sin(i * 78.233) * 12345.678
      const az = (a - Math.floor(a)) * Math.PI * 2
      const el = 0.12 + (b - Math.floor(b)) * 1.3
      starPos.push(200 * Math.cos(el) * Math.sin(az), 200 * Math.sin(el), -200 * Math.cos(el) * Math.cos(az))
    }
    const starGeo = new THREE.BufferGeometry()
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3))
    this.stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: 0xfff6dc, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }),
    )
    this.stars.renderOrder = -9
    this.stars.visible = false
    this.skyGroup.add(this.stars)

    this.scene.add(this.skyGroup)
    this.applySkyColors()
  }

  private applySkyColors(): void {
    if (!this.skyMat) return
    const [sky, fog, , , , top, lit, shade] = this.envCurrent
    const night = this.envNum.night
    const u = this.skyMat.uniforms
    ;(u.mid.value as THREE.Color).copy(sky)
    ;(u.top.value as THREE.Color).copy(top)
    ;(u.horizon.value as THREE.Color).copy(fog)
    // الشمس تنزل وتحمرّ مع المغرب وتغيب، وبعدها القمر يطلع
    const set = clamp01(night / 0.4)
    const moon = clamp01((night - 0.5) / 0.5)
    ;(u.sunDir.value as THREE.Vector3).set(-0.34, 0.42 - 0.24 * set, -1).normalize()
    ;(u.sunColor.value as THREE.Color).setRGB(1, 0.93 - 0.4 * set, 0.76 - 0.58 * set)
    u.sunPower.value = 1 - clamp01((night - 0.25) / 0.35)
    ;(this.moon.material as THREE.SpriteMaterial).opacity = moon
    this.moon.visible = moon > 0.01
    const c = this.clouds.material.uniforms
    ;(c.lit.value as THREE.Color).copy(lit)
    ;(c.shade.value as THREE.Color).copy(shade)
    c.opacity.value = HARBOR ? 0.3 + 0.55 * night : 1 - 0.06 * night
  }

  private driftClouds(dt: number): void {
    this.clouds.rotation.y += dt * 0.0016
  }

  // سرعة الجري الكاملة الحالية (بدون أثر البداية البطيئة بعد سؤال أو وقوع)
  private runSpeed(): number {
    return BASE_SPEED * this.speedMult
  }

  // مضاعف السرعة المطلوب الآن: سرعة المرحلة، وتزيد شوية مع كل سؤال يتجاوب جوه نفس المرحلة
  private targetMult(): number {
    if (this.tutorial) return TUTORIAL_SPEED
    const st = STAGES[this.stageIndex]
    return st.speed * (1 + SPEED_PER_QUESTION * Math.max(0, this.answered - st.from))
  }

  // المسافة اللي هيقطعها الشارع خلال seconds ثانية جري، بحسب تسارع البداية واقتراب السرعة من سرعة المرحلة
  private predictDistance(seconds: number): number {
    let dist = 0
    let factor = this.speedFactor
    let mult = this.speedMult
    const target = this.targetMult()
    for (let t = 0; t < seconds; t += 0.1) {
      factor = Math.min(1, factor + 0.1 / 3.5)
      mult += (target - mult) * Math.min(1, 0.1 * SPEED_LERP)
      dist += BASE_SPEED * mult * factor * 0.1
    }
    return dist
  }

  // ---------- العالم ----------
  // نسيج أرضية متكرر (يتحرك بإزاحة الإحداثيات مع سرعة العالم): tile = طول البلاطة بوحدات العالم
  private tileTexture(file: string, tile: number, width: number): THREE.Texture {
    const tex = loadWorld(assetUrl(file))
    tex.colorSpace = THREE.SRGBColorSpace
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping
    tex.anisotropy = 8
    tex.repeat.set(width / tile, 320 / tile)
    return tex
  }
  private scrolls: Array<{ tex: THREE.Texture; tile: number }> = []
  private backdrop: THREE.Mesh | null = null
  private playerShadow = buildShadow(1.4, 1.0, 0.05, 0.9)

  private harbor: Harbor | null = null
  /** كل حاجة العالم الحالي حطها في المشهد، عشان تتشال لو السنة اتغيرت */
  private worldParts: THREE.Object3D[] = []
  /** رقم آخر عالم اتطلب: تحميل قديم خلص متأخر ما يركبش فوق الجديد */
  private worldJob = 0

  /** بيبني عالم this.world. كود الميناء بيتحمّل لطالب تالتة بس */
  private openWorld(): void {
    const job = ++this.worldJob
    HARBOR = this.world === 'harbor'
    if (!HARBOR) {
      dropEarly()
      return this.buildWorld()
    }
    worldFiles.push(this.openHarbor(job))
  }

  /** عمرها ما بترمي خطأ: لو رمت، worldFiles كلها بتقع والطالب يفضل على "جاري التحميل" */
  private async openHarbor(job: number): Promise<void> {
    const stale = (): boolean => job !== this.worldJob || this.disposed
    let what = 'failed'
    try {
      const timeout = visibleWait(CODE_WAIT_MS).then(() => Promise.reject(new Error('timeout')))
      const m = await Promise.race([(earlyCode ?? Promise.reject(new Error('not preloaded'))).catch(() => withRetry(harborCode)), timeout])
      if (stale()) return
      what = 'build failed'
      const from = worldFiles.length
      this.buildHarborWorld(m.buildHarbor)
      this.applyEnv()
      await Promise.all(worldFiles.slice(from))
      dropEarly()
    } catch (e) {
      // ملف العالم ما نزلش (النت قطع)، أو الموبايل ما قدرش يبنيه: نكمّل في القاهرة بدل شاشة فاضية. الأسئلة بتفضل بتاعة سنته
      logError(`harbor ${what}: ${String(e)}`, 'Game.openWorld')
      if (stale()) return
      dropEarly()
      this.clearWorld()
      HARBOR = false
      const from = worldFiles.length
      this.buildWorld()
      this.reset()
      await Promise.all(worldFiles.slice(from))
    }
  }

  /** سنة الطالب اتحددت أو اتغيرت (دخول، اختيار السنة، خروج): نبدّل العالم. من شاشة البداية بس */
  setWorld(world: World): void {
    if (world === this.world || this.phase !== 'ready') return
    this.world = world
    this.container.classList.remove('ready')
    this.pendingModels += 1
    this.clearWorld()
    const from = worldFiles.length
    this.openWorld()
    this.reset()
    this.emit(true)
    const job = this.worldJob
    void Promise.all(worldFiles.slice(from)).then(() => {
      if (this.disposed) return
      if (job === this.worldJob) this.container.classList.add('ready')
      this.modelDone()
    })
  }

  private clearWorld(): void {
    for (const o of this.worldParts) {
      this.scene.remove(o)
      // نفضّي كارت الشاشة من العالم القديم (الموبايلات الضعيفة ما تستحملش الاتنين)
      o.traverse((c) => {
        const mesh = c as THREE.Mesh
        mesh.geometry?.dispose()
        for (const m of [mesh.material].flat() as Array<THREE.MeshBasicMaterial | undefined>) m?.map?.dispose()
      })
    }
    this.worldParts = []
    this.harbor = null
    this.backdrop = this.backdropNight = null
    this.scrolls = []
    this.scenery = []
    this.props = []
    this.dashes = null
    this.lanterns = []
  }

  private buildHarborWorld(build: typeof import('./harbor').buildHarbor): void {
    this.harbor = build((file) => loadWorld(assetUrl(`sec3-c1/${file}`)))
    this.scene.add(this.harbor.root)
    this.worldParts.push(this.harbor.root)
    for (const lamp of this.harbor.lamps) {
      const halo = new THREE.Sprite(this.lanternHaloMat)
      halo.scale.set(3, 3, 1)
      halo.visible = false
      lamp.add(halo)
      this.lanterns.push(halo)
    }
  }

  private buildWorld(): void {
    const before = new Set(this.scene.children)
    // أرضية الطريق: بلاط حجارة مرصوص؛ لون العالم يلوّنه بخفة فقط حتى يبقى شكل الحجارة
    const groundTex = this.tileTexture('world/ground-cobble.webp', 4.2, 7.2)
    this.groundMat.map = groundTex
    this.groundMat.needsUpdate = true
    this.scrolls.push({ tex: groundTex, tile: 4.2 })
    const walkTex = this.tileTexture('world/sidewalk-stone.webp', 3.4, 3.4)
    this.sidewalkMat.map = walkTex
    this.sidewalkMat.needsUpdate = true
    this.scrolls.push({ tex: walkTex, tile: 3.4 })

    // خلفية آخر الشارع: مسجد وقلعة ثابتان بعيدًا (بعيدان جدًا فلا يتحركان)، بدون ضباب لأن أسفلها يتلاشى بلون الضباب
    const bdTex = loadWorld('/assets/world/backdrop-citadel.webp')
    bdTex.colorSpace = THREE.SRGBColorSpace
    const bd = new THREE.Mesh(
      new THREE.PlaneGeometry(200, 100),
      new THREE.MeshBasicMaterial({ map: bdTex, transparent: true, fog: false, depthWrite: false }),
    )
    bd.position.set(0, 47, -198)
    bd.renderOrder = -2
    this.scene.add(bd)
    this.backdrop = bd
    // نسخة الليل من نفس القلعة بنفس المقاس والمكان، تظهر فوق نسخة النهار تدريجيًا مع الليل
    const nightTex = loadLater('/assets/round/backdrop-citadel-night.webp')
    nightTex.colorSpace = THREE.SRGBColorSpace
    const bdn = new THREE.Mesh(
      bd.geometry,
      new THREE.MeshBasicMaterial({ map: nightTex, transparent: true, fog: false, depthWrite: false, opacity: 0 }),
    )
    bdn.position.copy(bd.position)
    bdn.renderOrder = -1
    bdn.visible = false
    this.scene.add(bdn)
    this.backdropNight = bdn

    const ground = new THREE.Mesh(box, this.groundMat)
    ground.scale.set(7.2, 0.2, 320)
    ground.position.set(0, -0.1, -90)
    this.scene.add(ground)
    // الرصيف يمتد تحت واجهات المباني (x=±6.4) ليلتصق بها بلا فاصل
    for (const side of [-1, 1]) {
      const walk = new THREE.Mesh(box, this.sidewalkMat)
      walk.scale.set(3.4, 0.35, 320)
      walk.position.set(side * 5.3, 0.05, -90)
      this.scene.add(walk)
    }
    // خطوط الطريق كلها رسمة واحدة: شبه بعض وبينهم 7، فبيتحركوا مع بعض ويرجعوا 7
    const dashes = new THREE.InstancedMesh(box, mat(0x8d6c4c), DASH_COUNT * 2)
    const dash = new THREE.Object3D()
    dash.scale.set(0.14, 0.04, 2.4)
    for (let i = 0; i < DASH_COUNT * 2; i++) {
      dash.position.set(i % 2 ? 1 : -1, 0.02, 28 - Math.floor(i / 2) * 7)
      dash.updateMatrix()
      dashes.setMatrixAt(i, dash.matrix)
    }
    dashes.frustumCulled = false
    this.scene.add(dashes)
    this.dashes = dashes
    // نخل وطاولات أواني على الرصيفين
    for (let i = 0; i < PROP_COUNT; i++) {
      for (const side of [-1, 1]) {
        const file = (i + (side > 0 ? 1 : 0)) % 3 === 0 ? 'world/copper-stall.webp' : 'cairo-palm.webp'
        const prop = buildProp(file)
        prop.position.set(side * 4.7, 0.1, 32 - i * 14)
        this.scene.add(prop)
        this.props.push(prop)
      }
    }
    // واجهات مباني مستوية على جانبي الشارع، تواجه المسار (المنظور تأتي به الكاميرا)
    const facades = ['world/facade-1.webp', 'world/facade-2.webp', 'world/facade-3.webp', 'world/facade-4.webp']
    for (let i = 0; i < FACADE_COUNT; i++) {
      for (const side of [-1, 1]) {
        const file = facades[(i * 3 + (side > 0 ? 1 : 0) * 2 + (i >> 2)) % facades.length]
        const plane = new THREE.Mesh(facadeGeometry, facadeMaterial(file))
        plane.position.set(side * 6.4, FACADE_SIZE / 2 + 0.2, FACADE_START_Z - i * FACADE_SIZE)
        plane.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2
        // بلكونة الجنود والعلم على بعض مباني الجانب الأيمن (تُرسم فوق الواجهة وتواجه الكاميرا)
        if (side > 0 && i % 6 === 2) {
          const balcony = sprite('world/balcony-soldiers.webp', 4.6, 0, 3.07, true)
          balcony.position.set(-1.4, -0.6, 0.5)
          plane.add(balcony)
        }
        // فانوس معلّق قدام كل واجهة بهالة دافية، يولع مع المغرب والليل (مخفي بالنهار فلا يكلّف شيئًا)
        const lantern = new THREE.Group()
        const glass = sprite('round/lantern-glow.webp', 0.62, 0.5, 1.24)
        lantern.add(glass)
        const halo = new THREE.Sprite(this.lanternHaloMat)
        halo.scale.set(3.4, 3.4, 1)
        halo.position.y = -0.25
        lantern.add(halo)
        lantern.position.set(i % 2 === 0 ? 2.6 : -2.9, -1.4, 0.7)
        lantern.visible = false
        plane.add(lantern)
        this.lanterns.push(lantern)
        this.scene.add(plane)
        this.scenery.push(plane)
      }
    }
    this.worldParts = this.scene.children.filter((o) => !before.has(o))
  }

  private reset(): void {
    this.tutorial = null
    for (const o of this.obstacles) this.scene.remove(o.mesh)
    for (const c of this.coinsList) this.scene.remove(c.mesh)
    for (const q of this.questionIcons) this.scene.remove(q.mesh)
    this.setStage(0, true)
    this.obstacles = []
    this.coinsList = []
    this.questionIcons = []
    this.phase = 'ready'
    this.lives = MAX_LIVES
    this.lifeGiven = false
    this.coinCount = 0
    this.answered = 0
    this.iconOut = false
    this.qClock = 0
    this.qDue = FIRST_QUESTION_SECONDS
    this.finishT = 0
    this.finishZ = 0
    this.rowsSinceFull = 99
    this.fullStreak = 0
    this.bumpT = -1
    this.aliBumpFrom = 9
    this.bumpDir = 0
    this.speedFactor = 0.5
    // صفوف عوائق أولية: أول صف يصل بعد FIRST_ROW_SECONDS من بدء الجري (قبل أول سؤال)، وتتوالى بنفس الفاصل
    // حتى مسافة الظهور؛ ثم يكمل التوليد المعتاد بفاصل متصل (rowDistance يحفظ الفرق عن SPAWN_Z)
    this.quietRows = 0
    this.trail.clear()
    this.hantourPlan = null
    this.rowDistance = 0
    {
      const gap = STAGES[0].gap
      let z = -this.predictDistance(FIRST_ROW_SECONDS)
      let last = z
      for (; z > SPAWN_Z; z -= gap) {
        this.spawnRow(z)
        last = z
      }
      this.rowDistance = last - SPAWN_Z
    }
    this.lane = 1
    this.x = 0
    this.y = 0
    this.ground = 0
    this.vy = 0
    this.slideT = 0
    this.jumpBuffer = 0
    this.invuln = 0
    this.magnetT = 0
    this.shieldT = 0
    this.stumbleT = 0
    this.catching = false
    this.hang = 0
    this.player.root.visible = true
    this.player.root.position.set(0, 0, 0)
    this.player.body.rotation.set(0, 0, 0)
    this.player.body.position.set(0, 0, 0)
    this.hang = 0
    this.playerAnim = ''
    this.introTurn = Math.PI
    this.introW = 1
    // محمد علي يقف خلف المدرس ويلوّح بقبضته قبل الانطلاق
    this.aliMode = 'intro'
    this.aliT = 0
    this.catchPhi = 0
    this.ali.root.visible = true
    this.ali.root.position.set(-1.4, 0, 2.6)
    this.ali.root.rotation.set(0, -0.5, 0)
    this.ali.body.rotation.set(0, 0, 0)
    this.ali.body.position.set(0, 0, 0)
    this.emit(true)
  }

  // ---------- التحكم ----------
  private onPointerDown = (e: PointerEvent): void => {
    this.touchStart = { id: e.pointerId, x: e.clientX, y: e.clientY, fired: false }
  }
  private onPointerMove = (e: PointerEvent): void => {
    const t = this.touchStart
    if (!t || t.fired || t.id !== e.pointerId) return
    const dx = e.clientX - t.x
    const dy = e.clientY - t.y
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 26) return
    t.fired = true
    if (Math.abs(dx) > Math.abs(dy)) this.moveLane(dx > 0 ? 1 : -1)
    else if (dy < 0) this.jump()
    else this.slide()
  }
  private onPointerEnd = (e: PointerEvent): void => {
    if (this.touchStart?.id === e.pointerId) this.touchStart = null
  }
  private onKey = (e: KeyboardEvent): void => {
    const k = e.key
    if (k === 'ArrowLeft' || k === 'a') this.moveLane(-1)
    else if (k === 'ArrowRight' || k === 'd') this.moveLane(1)
    else if (k === 'ArrowUp' || k === 'w' || k === ' ') this.jump()
    else if (k === 'ArrowDown' || k === 's') this.slide()
  }

  // التحكم يشتغل بس والجري شغال: أثناء العد 3-2-1 المستر ما يتحركش يمين ولا شمال ولا ينط ولا يتزحلق
  private canControl(): boolean {
    return this.phase === 'running' && !this.paused
  }

  /** في الديمو: الحركة دي وقتها دلوقتي؟ (في الجولة العادية دايمًا أيوه) */
  private allowed(g: Gesture): boolean {
    return !this.tutorial || this.tutorial.allow(g, this.lane)
  }

  // ---------- الإيقاف المؤقت ----------
  // اللعبة كلها بتتجمد مكانها (الشارع والمستر ومحمد علي والمؤقتات)، والصورة تفضل ظاهرة
  private paused = false
  get isPaused(): boolean {
    return this.paused
  }
  setPaused(on: boolean): void {
    this.paused = on
    this.drawNow = true
    this.jumpBuffer = 0
  }
  private moveLane(dir: number): void {
    if (!this.canControl() || !this.allowed(dir < 0 ? 'left' : 'right')) return
    const next = this.lane + dir
    // محاولة الخروج من آخر مسار: يتعثر المدرس (بلا سقوط ولا خسارة محاولة) ويظهر محمد علي يجري خلفه ثم يتخلّف
    if (next < 0 || next > 2) {
      this.startBump(dir)
      return
    }
    this.lane = next
  }

  // ---------- تعثر الحافة ----------
  private bumpT = -1
  private bumpDir = 0
  private aliBumpFrom = 9
  /** ترنّح المستر في خبطة الحافة؛ بيتقفل في زعقة محمد علي بعد القيام من وقعة */
  private bumpStagger = true
  private startBump(dir: number, stagger = true): void {
    // كل خبطة في الحافة: محمد علي يظهر ويزعق (من غير فترة انتظار بين الخبطات)
    if (this.phase !== 'running') return
    this.cb.onSound?.('bump')
    this.bumpT = 0
    this.bumpDir = dir
    this.bumpStagger = stagger
    const a = this.ali
    if (this.aliMode === 'bump' || this.aliMode === 'chase') {
      // ظاهر بالفعل: يكمّل من مكانه ويقرّب تاني من غير ما يرجع لورا الكاميرا
      this.aliMode = 'bump'
      this.aliBumpFrom = Math.min(9, Math.max(3, a.root.position.z))
      if (a.smile) a.smile.visible = false
      if (a.shout) a.shout.visible = true
    } else if (this.aliMode === 'gone') {
      this.aliMode = 'bump'
      this.aliBumpFrom = 9
      a.root.visible = true
      a.root.position.set(this.x - dir * 1.2, 0, 9)
      a.root.rotation.set(0, 0, 0)
      a.body.rotation.set(0, 0, 0)
      if (a.smile) a.smile.visible = false
      if (a.shout) a.shout.visible = true
    }
  }
  private endBump(): void {
    this.bumpT = -1
    if (this.aliMode === 'bump') {
      this.aliMode = 'gone'
      this.ali.root.visible = false
    }
  }
  /** نبضة التعثر 0..1..0 خلال أول BUMP_STAGGER ثانية */
  private bumpPulse(): number {
    return this.bumpStagger && this.bumpT >= 0 && this.bumpT < BUMP_STAGGER ? Math.sin((Math.PI * this.bumpT) / BUMP_STAGGER) : 0
  }
  private jump(): void {
    if (!this.canControl() || !this.allowed('up')) return
    if (this.y > this.ground + 0.01) {
      this.jumpBuffer = JUMP_BUFFER
      return
    }
    this.jumpBuffer = 0
    this.vy = JUMP_VELOCITY
    this.slideT = 0
    this.cb.onSound?.('jump')
  }
  private slide(): void {
    if (!this.canControl() || !this.allowed('down')) return
    this.jumpBuffer = 0
    if (this.slideT <= 0) this.cb.onSound?.('slide')
    this.slideFloor = this.slideT > 0 ? SLIDE_LOW : 0
    if (this.y > this.ground + 0.01) this.vy = -16
    this.slideT = SLIDE_SECONDS
  }

  // ---------- الحلقة ----------
  /**
   * أقل وقت بين رسمتين. الجري بأقصى سرعة الموبايل دايمًا. وفي الشاشات اللي الشارع فيها واقف (البداية، وكارت السؤال،
   * والنتيجة) 30 لقطة كفاية، والإيقاف صورة ثابتة: الموبايل يرتاح ويسخن أقل
   */
  private frameGap(): number {
    if (this.paused) return 480
    return this.phase === 'question' || this.phase === 'ready' || this.phase === 'over' || this.phase === 'complete' ? 30 : 0
  }
  /** المقاس اتغيّر (الصورة بتتمسح) أو الإيقاف اتغيّر: ارسم في اللقطة الجاية من غير انتظار */
  private drawNow = true
  private frame = (now: number): void => {
    if (!this.drawNow && now - this.last < this.frameGap()) {
      this.raf = requestAnimationFrame(this.frame)
      return
    }
    this.drawNow = false
    const dt = Math.min(0.05, (now - this.last) / 1000)
    this.last = now
    if (!this.lost) {
      if (!this.paused) this.step(dt)
      this.hideIntroModels()
      this.renderer.render(this.scene, this.camera)
    }
    this.raf = requestAnimationFrame(this.frame)
  }

  // في الديمو الوقت كله بيقف ويرجع (الشارع والمستر ومحمد علي) لحد ما الطالب يعمل الحركة
  private step(dt: number): void {
    const settled = Math.abs(this.x - LANES[this.lane]) < 0.2
    this.update(this.tutorial ? dt * this.tutorial.tick(dt, this.lane, settled) : dt)
  }

  // وضع صور المشاهد: لقطة البداية تعرضها الواجهة كصورة، فنخفي المجسمين خلفها ولا نقرّب الكاميرا
  private sceneMode = true
  setSceneMode(on: boolean): void {
    this.sceneMode = on
  }
  private hideIntroModels(): void {
    const catchCards = this.phase === 'stumble' && this.catching && this.stumbleT >= 0.9
    // لقطة الوصول للقلعة: صور الاحتفال تظهر بعد FINISH_CARDS_AT فيختفي المجسمان خلفها
    const winCards = (this.phase === 'finish' && this.finishT >= FINISH_CARDS_AT) || this.phase === 'complete'
    if (!this.sceneMode || (this.phase !== 'ready' && !catchCards && !winCards)) return
    this.player.root.visible = false
    this.ali.root.visible = false
    if (this.playerModel) this.playerModel.root.visible = false
    if (this.aliModel) this.aliModel.root.visible = false
  }

  private update(dt: number): void {
    if (this.phase === 'countdown') {
      this.countdownT += dt
      this.countdown = 3 - Math.floor(this.countdownT)
      if (this.countdownT >= 3) {
        this.phase = 'running'
        this.countdown = 0
        // ينطلق المدرس فيجري محمد علي خلفه ويتخلّف حتى يخرج من الكادر
        if (this.aliMode === 'intro') {
          this.aliMode = 'chase'
          this.aliT = 0
        }
      }
    }

    const moving = this.phase === 'running'
    if (moving) this.speedFactor = Math.min(1, this.speedFactor + dt / 3.5)
    if (this.bumpT >= 0) {
      this.bumpT += dt
      if (this.bumpT >= BUMP_TOTAL) this.endBump()
    }
    if (moving) this.speedMult += (this.targetMult() - this.speedMult) * Math.min(1, dt * SPEED_LERP)
    // التعثر يبطّئ الجري لحظة فيقترب محمد علي
    let speed = moving ? this.runSpeed() * this.speedFactor * (1 - 0.35 * this.bumpPulse()) : 0

    if (this.phase === 'finish') {
      // الشارع واقف (speed = 0) والمستر هو اللي بيجري قدام ناحية القلعة، يبدأ بنص السرعة ويوصل لسرعته في نص ثانية
      this.finishT += dt
      speed = 0
      const v = FINISH_RUN_SPEED * (0.5 + 0.5 * ease(this.finishT / 0.5))
      this.finishZ -= v * dt
      this.runPhase += dt * (6 + v * 0.45)
      // العملات اللي في طريقه يلمّها وهو جاري
      for (const c of this.coinsList) {
        const p = c.mesh.position
        if (!c.taken && Math.abs(p.x - this.x) < 0.9 && Math.abs(p.z - this.finishZ) < 0.9) {
          c.taken = true
          this.takeCoin()
          this.scene.remove(c.mesh)
        }
      }
      this.coinsList = this.coinsList.filter((c) => !c.taken)
      if (this.finishT >= WIN_SECONDS) this.phase = 'complete'
    }

    if (this.phase === 'stumble') {
      this.stumbleT += dt
      if (this.stumbleT >= this.stumbleDur) {
        // محمد علي يغادر الكادر ويعود المدرس للجري (أو تنتهي الجولة لو نفدت المحاولات)
        if (this.catching) {
          this.aliMode = 'gone'
          this.ali.root.visible = false
        }
        this.catching = false
        this.hang = 0
        this.player.body.rotation.x = 0
        this.player.body.position.y = 0
        if (this.lives <= 0) {
          this.phase = 'over'
        } else {
          this.phase = 'running'
          this.invuln = INVULN_SECONDS
          this.speedFactor = 0.5
          // لسه معاه محاولات: محمد علي يطلع وراه ويزعق والكلام يظهر، زي خبطة الحافة بالظبط
          // (من غير ترنّح الحافة، المستر لسه قايم من الوقعة)
          // محمد علي ورا المستر بس مزاح ناحية نص الطريق عشان ما يغطّيش عليه
          this.startBump(this.lane === 0 ? -1 : 1, false)
        }
      }
    }

    if (moving) {
      this.qClock += dt
      if (this.magnetT > 0) this.magnetT = Math.max(0, this.magnetT - dt)
      if (this.shieldT > 0) this.shieldT = Math.max(0, this.shieldT - dt)
      this.runPhase += dt * (6 + speed * 0.45)
      if (!this.tutorial) this.spawn(speed, dt)
      this.collide()
    }

    this.updateEnv(dt)
    this.movePlayer(dt)
    this.moveWorld(speed, dt)
    this.tutorial?.moved(speed * dt)
    this.trail.update(
      dt,
      speed * dt,
      this.x,
      this.y,
      this.player.root.position.z,
      this.phase === 'running' && speed > 0 && this.player.root.visible,
    )
    this.animatePlayer(dt)
    this.syncPlayerModel(dt, speed)
    this.updateAli(dt)
    this.updateCamera(dt)
    this.emit(false)
  }

  private movePlayer(dt: number): void {
    const targetX = LANES[this.lane]
    this.x += (targetX - this.x) * Math.min(1, dt * 14)
    if (this.phase === 'running' || this.phase === 'countdown' || this.phase === 'finish') {
      // الأرض تحتنا: سطح أعلى عائق "ينفع الوقوف عليه" المستر فوقه أو نازل عليه من فوق
      const prevY = this.y
      this.ground = this.surfaceBelow(prevY, this.vy <= 0)
      if (this.y > this.ground || this.vy > 0) {
        this.vy -= GRAVITY * dt
        this.y += this.vy * dt
        if (this.y <= this.ground) {
          this.y = this.ground
          this.vy = 0
          // سحبة لفوق قبل الهبوط بلحظة: ينط تاني أول ما يلمس الأرض (مهمة في الليل لما صفين يجوا ورا بعض)
          if (this.jumpBuffer > 0 && this.phase === 'running') {
            this.vy = JUMP_VELOCITY
            this.jumpBuffer = 0
          }
        }
      }
      if (this.jumpBuffer > 0) this.jumpBuffer -= dt
      if (this.slideT > 0) this.slideT -= dt
    }
    if (this.invuln > 0) this.invuln -= dt
    this.player.root.position.x = this.x
    // في لقطة الوصول المستر بيجري لقدام والشارع واقف؛ غير كده مكانه ثابت عند z=0
    this.player.root.position.z = this.phase === 'finish' || this.phase === 'complete' ? this.finishZ : 0
    // ظل المدرس يبقى على الأرض ويصغر كلما ارتفع في القفز
    const lift = 1 / (1 + (this.y - this.ground) * 0.6)
    this.playerShadow.position.set(this.x, this.ground + 0.05, this.player.root.position.z + 0.1)
    this.playerShadow.scale.set(1.4 * lift, 1.0 * lift, 1)
    this.playerShadow.visible =
      this.phase === 'running' || this.phase === 'countdown' || this.phase === 'question' ||
      (this.phase === 'finish' && this.finishT < FINISH_CARDS_AT)
    this.player.root.position.y = this.y + this.hang + 0.1 * Math.abs(Math.sin(this.bumpPulse() * Math.PI * 2))
    this.player.root.visible = this.invuln <= 0 || Math.floor(this.invuln * 12) % 2 === 0
    // الدرع يومض في آخر ثانيتين
    this.shieldMesh.visible = this.shieldT > 2 || (this.shieldT > 0 && Math.floor(this.shieldT * 8) % 2 === 0)
  }

  private animatePlayer(dt: number): void {
    const p = this.player
    if (this.phase === 'stumble' && !this.catching) {
      // سقطة عادية: يتعثر للأمام ثم ينهض سريعًا
      const t = this.stumbleT
      const k = ease(t / 0.3) * (1 - ease((t - 0.5) / 0.3))
      p.body.rotation.x = -1.4 * k
      p.body.position.y = 0.3 * k
      return
    }
    if (this.phase === 'stumble') {
      // يقع للأمام، ثم يرفعه محمد علي من ياقته فيتدلّى ويحرّك قدميه، ثم يُفلته
      const t = this.stumbleT
      const fall = ease(t / 0.35)
      const lift = ease((t - 0.5) / 0.3) * (1 - ease((t - CATCH_RELEASE_AT) / 0.45))
      p.body.rotation.x = -1.4 * fall * (1 - lift) - 0.1 * lift
      p.body.position.y = 0.3 * fall * (1 - lift)
      this.hang = 0.4 * lift
      const flail = lift * Math.sin(t * 13)
      p.legL.rotation.x = 0.5 * flail
      p.legR.rotation.x = -0.5 * flail
      p.armL.rotation.x = -0.4 * flail
      p.armR.rotation.x = 0.4 * flail
      // يبتسم بإحراج
      p.head.rotation.z = lift * Math.sin(t * 7) * 0.12
      return
    }
    if (this.slideT > 0) {
      p.body.rotation.x = 1.3
      p.body.position.y = 0.3
      p.legL.rotation.x = -0.2
      p.legR.rotation.x = -0.2
      return
    }
    p.body.rotation.x = 0
    p.body.position.y = 0
    if (this.y > this.ground + 0.02) {
      p.legL.rotation.x = -0.8
      p.legR.rotation.x = 0.5
      p.armL.rotation.x = 0.9
      p.armR.rotation.x = 0.9
    } else if (this.phase === 'running' || this.phase === 'countdown') {
      const s = Math.sin(this.runPhase)
      const amp = this.phase === 'running' ? 0.9 : 0.25
      p.legL.rotation.x = s * amp
      p.legR.rotation.x = -s * amp
      p.armL.rotation.x = -s * amp
      p.armR.rotation.x = s * amp
    }
    void dt
  }

  // ---------- محمد علي ----------
  private runPose(r: Rig, phase: number, amp = 0.95): void {
    const s = Math.sin(phase)
    r.legL.rotation.x = s * amp
    r.legR.rotation.x = -s * amp
    r.armL.rotation.x = -s * amp
    r.armR.rotation.x = s * amp
    r.body.position.y = Math.abs(s) * 0.06
  }

  // ينقل وضع المدرس (موضع، ميل السقوط أو الانزلاق، الرفع في لقطة الإمساك) إلى الموديل ويختار حركته
  private syncPlayerModel(dt: number, speed: number): void {
    const m = this.playerModel
    if (!m) return
    const p = this.player
    m.root.visible = p.root.visible
    // الارتفاع (القفز والرفع في لقطة الإمساك) من المنطق؛ الميل والسقوط والانزلاق من حركات Mixamo نفسها
    m.root.position.set(p.root.position.x, p.root.position.y, p.root.position.z)
    m.root.rotation.x = 0

    const t = this.stumbleT
    const airborne = this.y > this.ground + 0.02 && (this.phase === 'running' || this.phase === 'countdown')
    let key: string
    if (this.phase === 'stumble') {
      if (!this.catching) key = t < 0.65 ? 'trip' : 'run'
      else if (t < 0.5) key = 'trip'
      else key = t < CATCH_RELEASE_AT ? 'dejected' : 'idle'
    } else if (airborne) key = 'jump'
    else if (this.slideT > 0) key = 'slide'
    else if (this.phase === 'running' || this.phase === 'finish') key = 'run'
    else key = 'idle'

    if (key !== this.playerAnim) {
      const prev = this.playerAnim
      this.playerAnim = key
      switch (key) {
        // أول 0.6 ثانية من مقطع التعثر وقفة بلا حركة؛ الوقوع الفعلي بين 0.75 و1.35، فنبدأ من 0.55
        case 'trip': m.play('trip', 0.06, { once: true, timeScale: 1.6, startAt: 0.55, restart: true }); break
        // محبط ومرتخٍ وهو معلّق من ياقته: وقفة هادئة مع رأس منكسر (الأوضاع تُضاف أدناه)
        case 'dejected': m.play('idle', 0.3, { restart: true }); break
        // نضغط الحركة لتنتهي مع انتهاء الفعل في المنطق (زمن الهواء 2v/g وزمن الانزلاق)
        case 'jump':
          m.play('jump', 0.06, { once: true, timeScale: m.actions.jump.getClip().duration / ((2 * JUMP_VELOCITY) / GRAVITY), restart: true })
          break
        case 'slide':
          m.play('slide', 0.05, { once: true, timeScale: 0, restart: true })
          this.slideAnim = 0
          break
        // بعد السقوط ينهض بمزج أبطأ حتى لا يقفز فجأة من الاستلقاء للجري
        case 'run': m.play('run', prev === 'trip' ? 0.3 : 0.15, { restart: true }); break
        default: m.play('idle', 0.2, { restart: true })
      }
    }
    if (key === 'slide') {
      const want = Math.max(this.slideFloor, 1 - this.slideT / SLIDE_SECONDS)
      this.slideAnim += THREE.MathUtils.clamp(want - this.slideAnim, -dt * 6, dt * 6)
      m.actions.slide.time = this.slideAnim * m.actions.slide.getClip().duration
    }
    if (key === 'run') m.actions.run.timeScale = Math.max(0.7, speed / 16)

    // الإحباط: رأس منكسر للأمام ورقبة وظهر مائلان وتأرجح بطيء، يتلاشى عند الإفلات
    const dejected = key === 'dejected'
    const now = performance.now() / 1000
    m.pose('Head', dejected ? [0.3, Math.sin(now * 1.3) * 0.1, 0] : null)
    m.pose('Neck', dejected ? [0.12, 0, 0] : null)
    m.pose('Spine1', dejected ? [0.15, 0, 0] : null)
    m.pose('Spine2', null)
    // التعثر عند الحافة: يميل ناحية الحافة ثم يعتدل (بلا سقوط)
    const bump = this.phase === 'running' ? this.bumpPulse() : 0
    m.root.rotation.z = (dejected ? Math.sin(now * 2.2) * 0.07 : 0) - this.bumpDir * 0.42 * bump

    // المقدمة: يقف المدرس ووجهه للكاميرا (دوران كامل حول Y)، وعند الانطلاق يلف ويجري
    const facing = (this.phase === 'ready' || this.phase === 'countdown') && !this.sceneMode
    if (this.sceneMode && this.phase === 'ready') this.introTurn = 0
    this.introTurn += ((facing ? Math.PI : 0) - this.introTurn) * Math.min(1, dt * 9)
    m.root.rotation.y = this.introTurn + this.bumpDir * 0.3 * bump
    m.update(dt)
  }

  // يمرّر موضع واتجاه محمد علي (المحسوبين في updateAli/updateCatch) إلى الموديل ويختار حركته
  private syncAliModel(dt: number): void {
    const m = this.aliModel
    if (!m) return
    const a = this.ali
    m.root.visible = a.root.visible
    m.root.position.copy(a.root.position)
    m.root.rotation.y = a.root.rotation.y
    const now = performance.now() / 1000
    const holding = this.phase === 'stumble' && this.catching && this.stumbleT >= 0.45 && this.stumbleT < CATCH_RELEASE_AT
    if (this.aliMode === 'intro') {
      // واقف يعاتب المدرس بحركة Mixamo جاهزة (قبضتان وإيماءات غاضبة)
      m.play('angry')
      // الحركة الأصلية تضم يديه أمام بطنه داخل المعطف؛ ندوّر الذراعين قليلًا للأمام
      // والخارج فتظهر اليدان خارج المعطف أثناء الإيماءة
      m.pose('RightArm', [-0.9, 0.3, -0.3])
      m.pose('LeftArm', [-1.2, 0.3, 0])
      m.pose('Spine1', null)
      m.pose('Head', null)
    } else if (holding) {
      // يمسك المدرس من ياقته ويهزّه
      m.play('idle')
      m.pose('RightArm', [-2.25, -1.75 + Math.sin(now * 15) * 0.12, 2.5])
      m.pose('LeftArm', null)
      m.pose('Spine1', null)
      m.pose('Head', null)
    } else {
      m.play('run')
      m.pose('RightArm', null)
      m.pose('LeftArm', null)
      m.pose('Spine1', null)
      m.pose('Head', null)
    }
    m.update(dt)
  }

  private updateAli(dt: number): void {
    const a = this.ali
    this.aliT += dt
    const t = this.aliT
    this.syncAliModel(dt)
    if (this.phase === 'stumble') {
      if (this.catching) this.updateCatch()
      return
    }
    if (this.aliMode === 'intro') {
      // يرفع قبضته ويهزّها غاضبًا وهو يصرخ، ويلتفت يمينًا ويسارًا
      const now = performance.now() / 1000
      a.armR.rotation.x = 2.6 + 0.25 * Math.sin(now * 14)
      a.armR.rotation.z = -0.25
      a.armL.rotation.x = 0.3
      a.head.rotation.y = Math.sin(now * 2.2) * 0.35
      a.body.position.y = Math.abs(Math.sin(now * 7)) * 0.05
      a.legL.rotation.x = Math.sin(now * 7) * 0.12
      a.legR.rotation.x = -Math.sin(now * 7) * 0.12
    } else if (this.aliMode === 'bump') {
      // يدخل من خلف الكاميرا ويجري خلف المدرس مباشرة، ثم يتخلّف ويخرج من الكادر لما يسبقه المدرس
      const e = Math.max(0, this.bumpT)
      a.root.visible = true
      a.root.rotation.y += (0 - a.root.rotation.y) * Math.min(1, dt * 10)
      a.armR.rotation.z = 0
      a.head.rotation.y = 0
      a.root.position.x += (this.x - this.bumpDir * 1.2 - a.root.position.x) * Math.min(1, dt * 6)
      this.runPose(a, t * 16)
      let z: number
      if (e < 0.45) z = this.aliBumpFrom - (this.aliBumpFrom - 3) * ease(e / 0.45)
      else if (e < 1.9) z = 3 + Math.sin(e * 5) * 0.12
      else z = 3 + 11 * ease((e - 1.9) / 0.9)
      a.root.position.z = z
    } else if (this.aliMode === 'chase') {
      // يلتفت ناحية الجري ويركض بسرعة أقل من العالم فيبتعد عن الكادر ناحية الكاميرا
      a.root.rotation.y += (0 - a.root.rotation.y) * Math.min(1, dt * 10)
      a.armR.rotation.z = 0
      a.head.rotation.y = 0
      a.root.position.x += (this.x - a.root.position.x) * Math.min(1, dt * 2)
      this.runPose(a, t * 14)
      a.root.position.z += (2 + t * 9) * dt
      if (a.root.position.z > 12) {
        this.aliMode = 'gone'
        a.root.visible = false
      }
    }
  }

  // لقطة الإمساك: يدخل من خلف الكاميرا، يمسك بياقة المدرس ويهزّه بتعبير منتصر ثم غاضب، ثم يغادر
  private updateCatch(): void {
    const a = this.ali
    const t = this.stumbleT
    a.root.visible = true
    const px = this.x + 0.35
    if (t < 0.45) {
      const k = ease(t / 0.45)
      a.root.position.set(px, 0, 12 - 11.3 * k)
      a.root.rotation.y = 0
      this.runPose(a, t * 20)
      a.head.rotation.y = 0
      a.armR.rotation.z = 0
      if (a.smile) a.smile.visible = true
      if (a.shout) a.shout.visible = false
    } else if (t < CATCH_RELEASE_AT) {
      const g = ease((t - 0.45) / 0.3)
      const shake = Math.sin(t * 15) * 0.1 * g
      a.root.position.set(px, 0, 0.7)
      a.root.rotation.y = 0.15 * g
      a.body.position.y = 0
      a.legL.rotation.x = 0
      a.legR.rotation.x = 0
      a.armL.rotation.x = 0.3 * g
      a.armR.rotation.x = 1.95 * g + shake
      a.armR.rotation.z = -0.55 * g
      a.head.rotation.y = Math.sin(t * 5) * 0.15
      // يبدّل بين ابتسامة المنتصر والصراخ الغاضب
      const angry = Math.floor((t - 0.45) / 0.5) % 2 === 1
      if (a.smile) a.smile.visible = !angry
      if (a.shout) a.shout.visible = angry
      if (a.browL && a.browR) {
        a.browL.rotation.z = angry ? -0.45 : 0.2
        a.browR.rotation.z = angry ? 0.45 : -0.1
      }
    } else {
      const k = (t - CATCH_RELEASE_AT) / 1.0
      a.root.rotation.y = Math.PI * ease(k * 3)
      a.armR.rotation.x = 1.95 * (1 - ease(k * 3))
      a.armR.rotation.z = -0.55 * (1 - ease(k * 3))
      if (a.smile) a.smile.visible = true
      if (a.shout) a.shout.visible = false
      if (k > 0.35) {
        a.root.position.z += 0.5 + (k - 0.35) * 40
        this.runPose(a, t * 20)
      }
    }
  }

  private camX = 0
  private camIntroPos = new THREE.Vector3(0.25, 2.05, 3.1)
  private camIntroLook = new THREE.Vector3(0, 1.85, 0)
  private camBase = new THREE.Vector3()
  private camLook = new THREE.Vector3()
  private camOrbit = new THREE.Vector3()
  private camTarget = new THREE.Vector3()

  private updateCamera(dt: number): void {
    this.camX += (this.x * 0.45 - this.camX) * Math.min(1, dt * 6)
    this.camBase.set(this.camX, CAM_HEIGHT, CAM_DIST)
    this.camLook.set(this.camX * 0.5, CAM_LOOK_Y, CAM_LOOK_Z)
    // لقطة افتتاحية قريبة على وجه المدرس أثناء الاستعداد والعد، ثم تعود الكاميرا لوضع الجري بسلاسة
    const intro = (this.phase === 'ready' || this.phase === 'countdown') && !this.sceneMode
    this.introW += ((intro ? 1 : 0) - this.introW) * Math.min(1, dt * 3.2)
    if (this.introW > 0.003) {
      this.camBase.lerp(this.camIntroPos, this.introW)
      this.camLook.lerp(this.camIntroLook, this.introW)
    }
    if (this.phase === 'stumble' && this.catching) {
      // أثناء لقطة الإمساك تدور الكاميرا حول الاثنين لتُظهر وجهيهما ثم تعود
      const t = this.stumbleT
      const phi = 2.6 * (ease((t - 0.5) / 1.8) - ease((t - CATCH_RELEASE_AT + 0.05) / 1.0))
      const w = clamp01(phi / 2.6)
      this.catchPhi = phi
      this.camTarget.set(this.x + 0.2, 1.62, 0.45)
      this.camOrbit.set(this.camTarget.x + Math.sin(phi) * 2.9, 1.75, this.camTarget.z + Math.cos(phi) * 2.9)
      this.camBase.lerp(this.camOrbit, w)
      this.camLook.lerp(this.camTarget, w)
    }
    this.camera.position.copy(this.camBase)
    this.camera.lookAt(this.camLook)
    this.skyGroup.position.copy(this.camera.position)
    // إضاءة تعبئة من اتجاه الكاميرا في المقدمة ولقطة الإمساك فقط (الشمس خلف الشخصيات فتظلم الوجوه)
    const catchW = this.phase === 'stumble' && this.catching ? clamp01(this.catchPhi / 1.2) : 0
    this.fillLight.position.copy(this.camera.position)
    this.fillLight.target.position.copy(this.camLook)
    this.fillLight.target.updateMatrixWorld()
    this.fillLight.intensity = 1.5 * Math.max(this.introW, catchW)
  }

  private moveWorld(speed: number, dt: number): void {
    const dz = speed * dt
    for (const s of this.scrolls) s.tex.offset.y += dz / s.tile
    this.harbor?.move(dz, dt)
    for (const o of this.obstacles) {
      o.mesh.position.z += dz
      if (o.vz && speed > 0) {
        o.mesh.position.z += o.vz * dt
        // الجرس «تن تن» قبل ما يوصل، والرجلين بيتبدلوا (أو الشكل المؤقت بيتهز)
        if (!o.belled && o.mesh.position.z > -(speed + o.vz) * HANTOUR_BELL_SECONDS) {
          o.belled = true
          this.cb.onSound?.('bell')
        }
        const t = performance.now() / 1000
        const frames = o.mesh.userData.frames as THREE.Sprite[] | undefined
        if (frames) frames.forEach((f, i) => (f.visible = Math.floor(t * 8) % frames.length === i))
        const bob = o.mesh.userData.bob as THREE.Sprite | undefined
        if (bob) bob.position.y = Math.abs(Math.sin(t * 12)) * 0.08
      }
    }
    // المغناطيس: العملة اللي توصل لمستوى المدرس في أي مسار تتسحب وتطير له من الجنب
    const pulling = this.magnetT > 0 && (this.phase === 'running' || this.phase === 'finish')
    for (const c of this.coinsList) {
      if (!c.pulled && pulling && c.mesh.position.z > -MAGNET_REACH && c.mesh.position.z < 1.5) {
        c.pulled = true
        c.pullT = 0
        // نخفي ظل العملة الأرضي وهي طايرة
        if (c.mesh.children[1]) c.mesh.children[1].visible = false
      }
      if (c.pulled) {
        if (this.phase === 'question' || this.phase === 'stumble') continue
        c.pullT += dt
        const target = new THREE.Vector3(this.x, this.y + 1.2, 0.2)
        const to = target.sub(c.mesh.position)
        const dist = to.length()
        const step = (24 + 90 * c.pullT) * dt
        if (dist <= Math.max(0.45, step)) {
          c.taken = true
          this.takeCoin()
          this.scene.remove(c.mesh)
          continue
        }
        c.mesh.position.addScaledVector(to, step / dist)
      } else c.mesh.position.z += dz
      // السبرايت لا يدور، فنحاكي دوران العملة بتضييق عرضها
      c.spin += dt * 4
      c.mesh.scale.x = 0.3 + 0.7 * Math.abs(Math.cos(c.spin))
    }
    // العملة اللي عدّت المدرس تختفي (لو فضلت لحد الكاميرا تبان ضخمة في أسفل الشاشة)
    this.coinsList = this.coinsList.filter((c) => {
      if (!c.taken && !c.pulled && c.mesh.position.z > 2.5) this.scene.remove(c.mesh)
      else if (!c.taken) return true
      return false
    })
    for (const q of this.questionIcons) {
      q.mesh.position.z += dz
      q.mesh.rotation.y += dt * 2
      q.mesh.position.y = 1.6 + Math.sin(performance.now() / 300) * 0.15
      // الأيقونة عدّت من جنب المدرس من غير ما ياخدها: نفس السؤال يرجع له بعد RETRY_GAP ثانية
      if (!q.missed && q.mesh.position.z > 1.5) {
        q.missed = true
        this.iconOut = false
        this.qClock = 0
        this.qDue = RETRY_GAP
      }
    }
    for (const s of this.scenery) {
      s.position.z += dz
      if (s.position.z > FACADE_START_Z + FACADE_SIZE) s.position.z -= FACADE_COUNT * FACADE_SIZE
    }
    for (const p of this.props) {
      p.position.z += dz
      if (p.position.z > 40) p.position.z -= PROP_COUNT * 14
    }
    if (this.dashes) {
      this.dashes.position.z += dz
      while (this.dashes.position.z > 3) this.dashes.position.z -= 7
    }
    this.obstacles = this.obstacles.filter((o) => this.keep(o.mesh))
    this.coinsList = this.coinsList.filter((c) => this.keep(c.mesh))
    this.questionIcons = this.questionIcons.filter((q) => this.keep(q.mesh))
  }

  private keep(mesh: THREE.Object3D): boolean {
    if (mesh.position.z > DESPAWN_Z) {
      this.scene.remove(mesh)
      return false
    }
    return true
  }

  // ---------- التوليد ----------
  private spawn(speed: number, dt: number): void {
    // أيقونة السؤال التالي: تظهر في الشارع بحيث توصل للمدرس عند qDue ثانية جري من آخر سؤال
    if (this.answered < QUESTION_COUNT && !this.iconOut) {
      const dist = this.predictDistance(Math.max(0, this.qDue - this.qClock))
      if (dist <= Math.abs(SPAWN_Z)) {
        this.spawnQuestion(this.answered, -Math.max(dist, 12))
        this.iconOut = true
        this.quietRows = 2
      }
    }

    const gap = STAGES[this.stageIndex].gap
    this.rowDistance += speed * dt
    while (this.rowDistance >= gap) {
      this.rowDistance -= gap
      this.spawnRow(SPAWN_Z + this.rowDistance)
    }
  }

  private laneBusy(lane: number, z: number, range: number): boolean {
    return this.obstacles.some(
      (o) => Math.abs(o.mesh.position.x - LANES[lane]) < 0.5 && Math.abs(o.mesh.position.z - z) < range,
    )
  }

  private spawnQuestion(index: number, z: number): void {
    // حارة فيها حنطور لسه ورا مكان الأيقونة: هيعدّي من جواها، فنعتبرها مشغولة
    const hantourIn = (l: number): boolean =>
      this.obstacles.some((o) => !!o.vz && Math.abs(o.mesh.position.x - LANES[l]) < 0.5 && o.mesh.position.z < z + 3)
    const free = [0, 1, 2].filter((l) => !this.laneBusy(l, z, 10) && !hantourIn(l))
    const pool = free.length ? free : [1]
    const lane = pool[Math.floor(Math.random() * pool.length)]
    // لو كل المسارات مشغولة، نزيل عوائق المسار المختار حول الأيقونة
    this.obstacles = this.obstacles.filter((o) => {
      const clash = Math.abs(o.mesh.position.x - LANES[lane]) < 0.5 && Math.abs(o.mesh.position.z - z) < 10
      if (clash) this.scene.remove(o.mesh)
      return !clash
    })
    this.addQuestionIcon(index, lane, z)
  }

  private addQuestionIcon(index: number, lane: number, z: number): void {
    const mesh = buildQuestionIcon()
    mesh.position.set(LANES[lane], 1.6, z)
    this.scene.add(mesh)
    this.questionIcons.push({ mesh, index, missed: false })
  }

  private addObstacle(kind: ObstacleKind, lane: number, z: number): void {
    const mesh = buildObstacle(kind)
    mesh.position.set(LANES[lane], 0, z)
    this.scene.add(mesh)
    this.obstacles.push({ kind, mesh, depth: OBSTACLE_DEPTH[kind] })
  }

  private addCoins(lane: number, z: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const mesh = buildCoin()
      mesh.position.set(LANES[lane], 1.1, z - i * 2)
      this.scene.add(mesh)
      this.coinsList.push({ mesh, taken: false, spin: Math.random() * Math.PI, pulled: false, pullT: 0 })
    }
  }

  /**
   * صف واحد حسب صعوبة المرحلة: عملات فقط، عائق واحد، عائقان (ومسار حر فيه عملات)، أو صف كامل
   * (صناديق تتنط أو مظلات تتنط أو تتزحلق تحتها؛ العربية عالية ما تتنطش فلا تدخل في صف كامل أبدًا).
   * عشان تفضل صعبة بس مش ظالمة: الصف الكامل لازم قبله fullGap صفوف عادية، ومفيش أكتر من صفين كاملين ورا بعض.
   */
  /**
   * الحنطور محتاج حارته فاضية في المسافة اللي هيلحقها قبل المستر. فلما نقرر حنطور بنحجز حارة
   * للصفوف الجاية (نشيل منها أي عائق جديد)، وبعدها نبعته في أول الحتة الفاضية دي.
   */
  private hantourPlan: { lane: number; rows: number } | null = null
  private spawnRow(z: number): void {
    const plan = this.hantourPlan
    if (plan && plan.rows <= 0) {
      this.hantourPlan = null
      if (this.spawnHantour(z, plan.lane)) return
    }
    const n = this.obstacles.length
    this.spawnRowBase(z)
    if (plan && plan.rows > 0) {
      plan.rows -= 1
      const laneOf = (o: Obstacle): number => LANES.findIndex((x) => Math.abs(o.mesh.position.x - x) < 0.5)
      const drop = (fn: (o: Obstacle, i: number) => boolean): void => {
        this.obstacles = this.obstacles.filter((o, i) => {
          const gone = i >= n && fn(o, i)
          if (gone) this.scene.remove(o.mesh)
          return !gone
        })
      }
      drop((o) => laneOf(o) === plan.lane)
      // الصفوف دي هتبقى جنب الحنطور وهو بيوصل للمستر: لازم حارة تانية غير حارته تفضل فاضية
      const others = [0, 1, 2].filter((l) => l !== plan.lane)
      const added = this.obstacles.slice(n)
      for (const zz of new Set(added.map((o) => Math.round(o.mesh.position.z)))) {
        const at = added.filter((o) => Math.abs(o.mesh.position.z - zz) < 3)
        if (others.every((l) => at.some((o) => laneOf(o) === l))) {
          const open = others[Math.floor(Math.random() * 2)]
          drop((o) => laneOf(o) === open && Math.abs(o.mesh.position.z - zz) < 3)
        }
      }
    }
  }

  private spawnRowBase(z: number): void {
    const lane = Math.floor(Math.random() * 3)
    if (this.quietRows > 0) {
      this.quietRows -= 1
      this.addCoins(lane, z, 3)
      this.rowsSinceFull += 1
      this.fullStreak = 0
      return
    }
    const st = STAGES[this.stageIndex]
    if (this.stageIndex >= 1) {
      if (Math.random() < PATTERN_CHANCE && this.spawnPattern(z, st)) return
      if (!this.hantourPlan && Math.random() < HANTOUR_CHANCE) {
        const speed = Math.max(this.runSpeed(), 1)
        const reach = Math.abs(z) * (HANTOUR_EXTRA_SPEED / (speed + HANTOUR_EXTRA_SPEED)) + 4
        this.hantourPlan = { lane: Math.floor(Math.random() * 3), rows: Math.ceil(reach / st.gap) + 1 }
      }
    }
    const [pCoins, pSingle, pPair] = st.mix
    let roll = Math.random()
    const fullAllowed = this.rowsSinceFull >= st.fullGap && this.fullStreak < 2
    // صف كامل غير مسموح هنا: يتحول لصف عائقين
    if (roll >= pCoins + pSingle + pPair && !fullAllowed) roll = pCoins + pSingle + Math.random() * pPair
    const kinds: ObstacleKind[] = ['crate', 'barrier', 'cart']
    const pick = (): ObstacleKind => kinds[Math.floor(Math.random() * kinds.length)]
    if (roll < pCoins) {
      this.addCoins(lane, z, 5)
    } else if (roll < pCoins + pSingle) {
      if (Math.random() < CRATE_CART_CHANCE) {
        // «سلّمة»: صندوق ووراه عربية على طول في نفس الحارة. تنزل فوق الصندوق وتنط من فوقه تعدّي العربية
        // (أو تغيّر الحارة؛ الحارتين التانيين فاضيين)
        this.addObstacle('crate', lane, z)
        this.addObstacle('cart', lane, z - Math.max(5, this.runSpeed() * CRATE_CART_SECONDS))
      } else this.addObstacle(pick(), lane, z)
      this.addCoins((lane + 1 + Math.floor(Math.random() * 2)) % 3, z, 4)
    } else if (roll < pCoins + pSingle + pPair) {
      for (let l = 0; l < 3; l++) if (l !== lane) this.addObstacle(pick(), l, z)
      this.addCoins(lane, z, 3)
    } else {
      let kind: ObstacleKind = Math.random() < 0.5 ? 'crate' : 'barrier'
      // صندوقين ورا بعض بسرعة: التاني يبقى مظلات عشان دايمًا يكون فيه طريقة تعدّي
      // (الصف بيوصل بعد كام ثانية والسرعة ممكن تكون زادت؛ ناخد الأسرع)
      const rowSeconds = st.gap / Math.max(this.runSpeed(), BASE_SPEED * this.targetMult())
      if (this.fullStreak > 0 && this.lastFullKind === 'crate' && rowSeconds < DOUBLE_CRATE_MIN_SECONDS) kind = 'barrier'
      for (let l = 0; l < 3; l++) this.addObstacle(kind, l, z)
      this.lastFullKind = kind
      this.rowsSinceFull = 0
      this.fullStreak += 1
      return
    }
    this.rowsSinceFull += 1
    this.fullStreak = 0
  }

  /** شكل مركب: زقزاق، أو تحت وفوق (لو الصف الكامل مسموح). بيرجّع false لو ما اتعملش */
  private spawnPattern(z: number, st: StageTheme): boolean {
    const speed = Math.max(this.runSpeed(), BASE_SPEED * this.targetMult())
    const fullAllowed = this.rowsSinceFull >= st.fullGap && this.fullStreak === 0
    if (fullAllowed && Math.random() < 0.4) {
      // تحت وفوق: مظلات بعرض الشارع، وبعدها بشوية صناديق بعرض الشارع
      const s = speed * UNDER_OVER_SECONDS
      for (let l = 0; l < 3; l++) {
        this.addObstacle('barrier', l, z)
        this.addObstacle('crate', l, z - s)
      }
      this.rowDistance -= s
      this.rowsSinceFull = 0
      this.fullStreak = 2
      this.lastFullKind = 'crate'
      return true
    }
    // زقزاق: الحارة الفاضية بتتنقل من جنب لجنب 3 مرات، وفيها عملات بتدلّ عليها
    const step = speed * ZIGZAG_SECONDS
    const kinds: ObstacleKind[] = ['crate', 'barrier', 'cart']
    let free = Math.random() < 0.5 ? 0 : 2
    for (let k = 0; k < 3; k++) {
      const zz = z - k * step
      for (let l = 0; l < 3; l++) if (l !== free) this.addObstacle(kinds[Math.floor(Math.random() * kinds.length)], l, zz)
      this.addCoins(free, zz + 2, 2)
      free = 2 - free
    }
    this.rowDistance -= 2 * step
    this.rowsSinceFull += 1
    this.fullStreak = 0
    return true
  }

  /**
   * حنطور جاي عكس المستر. هو أسرع من الشارع بـ HANTOUR_EXTRA_SPEED، فبيلحق بس العوائق اللي قدامه بمسافة
   * أقل من |z| × extra / (speed + extra) قبل ما يوصل للمستر؛ الحارة لازم تبقى فاضية في المسافة دي بس
   * (عشان ما يعدّيش من جوه حاجة). اللي أبعد من كده بيوصل للمستر قبل الحنطور.
   */
  private spawnHantour(z: number, only?: number): boolean {
    const speed = Math.max(this.runSpeed(), 1)
    const reach = Math.abs(z) * (HANTOUR_EXTRA_SPEED / (speed + HANTOUR_EXTRA_SPEED)) + 4
    const inWay = (x: number, zz: number): boolean => zz > z - 3 && zz < z + reach && Math.abs(x) < 0.5
    const clear = (only === undefined ? [0, 1, 2] : [only]).filter(
      (l) =>
        !this.obstacles.some((o) => inWay(o.mesh.position.x - LANES[l], o.mesh.position.z)) &&
        !this.questionIcons.some((q) => inWay(q.mesh.position.x - LANES[l], q.mesh.position.z)),
    )
    if (!clear.length) return false
    const lane = clear[Math.floor(Math.random() * clear.length)]
    this.addObstacle('hantour', lane, z)
    this.obstacles[this.obstacles.length - 1].vz = HANTOUR_EXTRA_SPEED
    // عملات في حارة تانية عشان يبقى فيه سبب تروح لها
    this.addCoins((lane + 1 + Math.floor(Math.random() * 2)) % 3, z, 4)
    this.rowsSinceFull += 1
    this.fullStreak = 0
    return true
  }

  // ---------- التصادم ----------
  /** أعلى سطح تحت المستر في حارته مش أعلى من رجليه (y): لو العائق أعلى منه يبقى خبطة مش وقوف */
  private surfaceBelow(y: number, falling: boolean): number {
    let top = 0
    for (const o of this.obstacles) {
      if (!LANDABLE[o.kind]) continue
      const p = o.mesh.position
      const half = o.depth / 2 + 0.3
      if (Math.abs(p.x - this.x) > 1.0 || p.z < -half || p.z > half + LAND_TAIL[o.kind]) continue
      const h = OBSTACLE_HEIGHT[o.kind]
      if (h <= y + (falling ? LAND_STEP[o.kind] : 0.001) && h > top) top = h
    }
    return top
  }

  private collide(): void {
    const height = this.slideT > 0 ? SLIDE_HEIGHT : STAND_HEIGHT
    for (const c of this.coinsList) {
      if (c.taken) continue
      const p = c.mesh.position
      if (Math.abs(p.x - this.x) < 0.9 && Math.abs(p.z) < 0.9 && this.y < 1.9 && this.y + height > 0.7) {
        c.taken = true
        this.takeCoin()
        this.scene.remove(c.mesh)
      }
    }
    this.coinsList = this.coinsList.filter((c) => !c.taken)

    for (const q of this.questionIcons) {
      const p = q.mesh.position
      if (Math.abs(p.x - this.x) < 1 && Math.abs(p.z) < 1) {
        this.scene.remove(q.mesh)
        this.questionIcons = this.questionIcons.filter((i) => i !== q)
        this.iconOut = false
        this.phase = 'question'
        // عملات درس الهدية بتترص والكارت مغطي الشارع
        if (this.tutorial) for (let k = 0; k < 16; k++) for (let l = 0; l < 3; l++) this.addCoins(l, -16 - k * 4.5 - l * 1.5, 1)
        this.cb.onQuestion(q.index)
        this.emit(true)
        return
      }
    }

    // في الديمو مفيش محاولات بتضيع
    if (this.invuln > 0 || this.tutorial) return
    for (const o of this.obstacles) {
      const p = o.mesh.position
      if (Math.abs(p.x - this.x) > 1.0 || Math.abs(p.z) > o.depth / 2 + 0.3) continue
      const hit =
        o.kind === 'barrier'
          ? this.slideT <= 0 && this.y < OBSTACLE_HEIGHT.barrier
          : this.y < OBSTACLE_HEIGHT[o.kind] - (LANDABLE[o.kind] && this.y > this.ground ? LAND_STEP[o.kind] : 0)
      if (hit && this.shieldT > 0) {
        // الدرع يمتص اصطدامًا واحدًا ثم يختفي (والعائق يتحطم)
        this.scene.remove(o.mesh)
        this.obstacles = this.obstacles.filter((x) => x !== o)
        this.shieldT = 0
        this.invuln = 0.6
        this.cb.onSound?.('shieldBreak')
        this.emit(true)
        return
      }
      if (hit) {
        this.lives -= 1
        // العائق الذي خبط فيه يتحطم ويختفي حتى لا يخترقه المدرس وهو يقع، ولا يخبط فيه ثانية
        this.scene.remove(o.mesh)
        this.obstacles = this.obstacles.filter((x) => x !== o)
        this.startStumble()
        return
      }
    }
  }

  // ---------- واجهة ----------
  private emit(force: boolean): void {
    const hud: Hud = {
      phase: this.phase,
      lives: this.lives,
      coins: this.coinCount,
      countdown: this.countdown,
      magnetLeft: Math.ceil(this.magnetT),
      shieldLeft: Math.ceil(this.shieldT),
      loading: this.pendingModels > 0,
      stage: this.stageIndex,
      answered: this.answered,
      catchT: this.phase === 'stumble' && this.catching ? Math.floor(this.stumbleT * 10) / 10 : -1,
      bumpT: this.bumpT >= 0 && this.aliMode === 'bump' ? Math.floor(this.bumpT * 10) / 10 : -1,
      finishT: this.phase === 'finish' ? Math.floor(this.finishT * 10) / 10 : -1,
      tutorial: this.tutorial ? this.tutorial.hud() : null,
    }
    const key = JSON.stringify(hud)
    if (!force && key === this.lastHud) return
    this.lastHud = key
    this.cb.onHud(hud)
  }

  private resize(): void {
    this.drawNow = true
    const w = this.container.clientWidth || 1
    const h = this.container.clientHeight || 1
    this.renderer.setSize(w, h, false)
    this.renderer.domElement.style.width = '100%'
    this.renderer.domElement.style.height = '100%'
    const aspect = w / h
    // نريد عرضًا ظاهرًا ثابتًا تقريبًا عند اللاعب مهما كانت نسبة الشاشة
    const vfov = 2 * Math.atan(CAM_HALF_WIDTH / CAM_DIST / Math.min(aspect, 0.7))
    this.camera.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(vfov), 50, 85)
    this.camera.aspect = aspect
    this.camera.position.set(this.camera.position.x, CAM_HEIGHT, CAM_DIST)
    this.camera.updateProjectionMatrix()
  }

  // لأغراض الاختبار فقط
  debug(): Record<string, number | string> {
    return {
      phase: this.phase,
      lane: this.lane,
      lives: this.lives,
      y: this.y,
      answered: this.answered,
      stage: this.stageIndex,
      speed: this.runSpeed() * this.speedFactor,
      qClock: this.qClock,
      iconOut: String(this.iconOut),
      obstacles: this.obstacles.length,
      coins: this.coinsList.length,
      questions: this.questionIcons.length,
    }
  }
}

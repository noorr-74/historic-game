import * as THREE from 'three'
import { buildAli, buildTeacher, type Rig } from './characters'
import { loadMixamoCharacter, type MixamoCharacter } from './mixamoCharacter'

export type Phase = 'ready' | 'countdown' | 'running' | 'question' | 'stumble' | 'over' | 'complete'

export type RewardKind = 'double' | 'life' | 'shield'

export interface Hud {
  phase: Phase
  lives: number
  score: number
  coins: number
  worldTime: number
  countdown: number
  doubleLeft: number
  shieldLeft: number
  loading: boolean
  worldIndex: number
  worldCount: number
  worldName: string
  final: boolean
  finalLeft: number
  /** ثواني لقطة الإمساك (مقرّبة لعُشر الثانية) أو -1 خارجها؛ تعرض الواجهة صور الإمساك حسبها */
  catchT: number
  /** ثواني ظهور محمد علي بعد تعثر الحافة (مقرّبة لعُشر الثانية) أو -1 خارجها */
  bumpT: number
}

export interface WorldTheme {
  name: string
  sky: number
  fog: number
  ground: number
  sidewalk: number
}

// الأول هو عالم القاهرة (الحملة الفرنسية). الباقي مؤقت لاختبار الانتقال بين العوالم
// وسيُستبدل بعوالم المنهج الحقيقية عند تصميمها.
export const WORLD_THEMES: WorldTheme[] = [
  { name: 'القاهرة — الحملة الفرنسية', sky: 0x8fd0ff, fog: 0xf3dcae, ground: 0xb08a66, sidewalk: 0xcfae80 },
  { name: 'عالم تجريبي ٢', sky: 0xf3b27a, fog: 0xf0c49a, ground: 0xa07a62, sidewalk: 0xc9a07a },
  { name: 'عالم تجريبي ٣', sky: 0x8a9fd0, fog: 0xb6bedc, ground: 0x8c7c78, sidewalk: 0xb0a0a0 },
  { name: 'عالم تجريبي ٤', sky: 0x9ad6b4, fog: 0xcfe6c4, ground: 0x9a8a64, sidewalk: 0xc2b080 },
  { name: 'عالم تجريبي ٥', sky: 0xd6a0c8, fog: 0xe6c4d8, ground: 0x9a7a88, sidewalk: 0xc4a0b0 },
  { name: 'عالم تجريبي ٦', sky: 0x7ab6c8, fog: 0xa8d0d8, ground: 0x7e8a8c, sidewalk: 0xa8b4b4 },
]

export const FINAL_SECONDS = 25
const ROW_GAP_FINAL = 9

export interface GameCallbacks {
  onHud(hud: Hud): void
  onQuestion(index: number): void
  onReward(kind: RewardKind): void
}

export const DOUBLE_SECONDS = 10
export const SHIELD_SECONDS = 10

export const WORLD_SECONDS = 60
export const QUESTION_TIMES = [7.5, 22.5, 37.5, 52.5]
export const MAX_LIVES = 3

const LANES = [-2, 0, 2]
const WHITE = new THREE.Color(0xffffff)
// العوائق تظهر أبعد بنحو 3 ثوانٍ من السرعة الحالية (كانت 110): مسافة الظهور وكثافة الضباب وقبة السماء مرتبطة ببعضها
const SPAWN_Z = -155
const DESPAWN_Z = 14
// تعثر الحافة: مدة التمايل، المدة الكلية لظهور محمد علي، والفاصل بين مرتين متتاليتين
const BUMP_STAGGER = 0.8
const BUMP_TOTAL = 2.9
const BUMP_COOLDOWN = 4.5
const ROW_GAP = 13
// أول صف عوائق يصل للاعب بعد هذه الثواني من بدء الجري، أي قبل أول سؤال (7.5 ث)
const FIRST_ROW_SECONDS = 3.0
const BASE_SPEED = 15
// السرعة ترتفع تدريجيًا خلال الدقيقة: 15 في البداية إلى 15 × 1.45 ≈ 21.8 عند نهايتها
const SPEED_RAMP = 0.45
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
const JUMP_VELOCITY = 9.5
const GRAVITY = 28
const SLIDE_SECONDS = 0.7
const STAND_HEIGHT = 1.8
const SLIDE_HEIGHT = 0.8

// السرعة متصلة عبر الرحلة كلها: العالم الأول يرتفع من 1 إلى 1+SPEED_RAMP،
// وكل عالم تالٍ يكمل من حيث انتهى السابق (بلا رجوع للسرعة الأولى) ويزيد WORLD_STEP تدريجيًا
const WORLD_STEP = 0.08
function worldSpeedFactor(worldIndex: number, worldTime: number): number {
  const p = Math.min(1, worldTime / WORLD_SECONDS)
  if (worldIndex === 0) return 1 + SPEED_RAMP * p
  return 1 + SPEED_RAMP + WORLD_STEP * (worldIndex - 1) + WORLD_STEP * p
}
function worldSpeed(worldIndex: number, worldTime: number): number {
  return BASE_SPEED * worldSpeedFactor(worldIndex, worldTime)
}

function signTexture(text: string): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 256
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#7a1f3d'
  ctx.fillRect(0, 0, 1024, 256)
  ctx.strokeStyle = '#f6e7bd'
  ctx.lineWidth = 10
  ctx.strokeRect(14, 14, 996, 228)
  ctx.fillStyle = '#ffffff'
  ctx.direction = 'rtl'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  let size = 100
  ctx.font = `bold ${size}px 'Segoe UI', Tahoma, sans-serif`
  while (ctx.measureText(text).width > 940 && size > 40) {
    size -= 6
    ctx.font = `bold ${size}px 'Segoe UI', Tahoma, sans-serif`
  }
  ctx.fillText(text, 512, 132)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

// بوابة تعبر المسارات الثلاثة، وعليها لافتة باسم العالم التالي
function buildGate(label: string): THREE.Object3D {
  const g = new THREE.Group()
  g.add(part(box, 0x6b4a2b, 0.5, 4.6, 0.6, -3.3, 2.3, 0))
  g.add(part(box, 0x6b4a2b, 0.5, 4.6, 0.6, 3.3, 2.3, 0))
  g.add(part(box, 0x5c3b22, 7.4, 0.7, 0.8, 0, 4.6, 0))
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(5.6, 1.4),
    new THREE.MeshBasicMaterial({ map: signTexture(label) }),
  )
  sign.position.set(0, 3.7, 0.42)
  g.add(sign)
  return g
}

type ObstacleKind = 'crate' | 'barrier' | 'cart'

interface Obstacle {
  kind: ObstacleKind
  mesh: THREE.Object3D
  depth: number
}
interface Coin {
  mesh: THREE.Object3D
  taken: boolean
  spin: number
}
interface QuestionIcon {
  mesh: THREE.Object3D
  index: number
}

const OBSTACLE_DEPTH: Record<ObstacleKind, number> = { crate: 1.0, barrier: 0.5, cart: 1.6 }
// ارتفاع العائق الذي يجب القفز فوقه (cart/crate). المظلة (barrier) إما تنزلق تحتها أو تقفز فوق سقفها (1.15)
const OBSTACLE_HEIGHT: Record<ObstacleKind, number> = { crate: 0.9, barrier: 1.15, cart: 2.0 }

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
const loader = new THREE.TextureLoader()
const spriteMaterials = new Map<string, THREE.SpriteMaterial>()

// ملفات world/… في assets/world وغيرها في assets/cairo
const assetUrl = (file: string): string => (file.startsWith('world/') ? `/assets/${file}` : `/assets/cairo/${file}`)

// soft: شفافية ناعمة تحفظ الظل الملامس للأرض المرسوم داخل الصورة (بدل قص ألفا الحافة)
function spriteMaterial(file: string, soft = false): THREE.SpriteMaterial {
  const key = file + (soft ? '#soft' : '')
  let m = spriteMaterials.get(key)
  if (!m) {
    const tex = loader.load(assetUrl(file))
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
  const ctx = c.getContext('2d')!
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

// سحابة ركامية ناعمة: دوائر متدرجة متراكبة بقاعدة أعرض وأخف
function cloudTexture(seed: number): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 256
  const ctx = c.getContext('2d')!
  const rnd = (a: number): number => {
    const s = Math.sin((a + seed * 13.1) * 78.233) * 43758.5453
    return s - Math.floor(s)
  }
  const puff = (x: number, y: number, r: number, a: number): void => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, `rgba(255,255,255,${a})`)
    g.addColorStop(0.55, `rgba(255,255,255,${a * 0.55})`)
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  for (let i = 0; i < 16; i++) {
    const t = i / 15
    const x = 70 + t * 372 + (rnd(i) - 0.5) * 30
    const bump = Math.sin(t * Math.PI)
    const y = 150 - bump * (28 + rnd(i + 20) * 34)
    puff(x, y, 34 + bump * 34 + rnd(i + 40) * 14, 0.85)
  }
  // قاعدة مسطحة بظل رمادي أزرق خفيف
  for (let i = 0; i < 8; i++) puff(80 + i * 48, 168, 40, 0.55)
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
    const tex = loader.load(assetUrl(file))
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
    const ctx = c.getContext('2d')!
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
  if (kind === 'crate') {
    g.add(buildShadow(1.9, 1.3))
    g.add(sprite('cairo-crate.webp', 1.35, 0.082))
  } else if (kind === 'cart') {
    // عربة المرجع الجديدة بظلها المرسوم تحتها (نسبة الصورة 1.5:1)
    g.add(buildShadow(3.3, 1.5, 0.04, 0.85))
    g.add(sprite('world/cart-new.webp', 2.7, 0.06, 1.8, true))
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
  g.add(sprite('question-book.webp', 1.7))
  return g
}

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
  // عدد الموديلات التي لم يكتمل تحميلها بعد (تنجح أو تفشل)؛ زر البدء ينتظر صفرها
  private pendingModels = 2
  private modelDone(): void {
    this.pendingModels = Math.max(0, this.pendingModels - 1)
    this.emit(true)
  }
  private fillLight = new THREE.DirectionalLight(0xfff2e0, 0)
  private introTurn = Math.PI
  private introW = 1
  private skyGroup = new THREE.Group()
  private skyMat!: THREE.ShaderMaterial
  private clouds: THREE.Sprite[] = []
  private cloudMats: THREE.SpriteMaterial[] = []
  private raf = 0
  private last = 0
  private resizeObserver: ResizeObserver

  private obstacles: Obstacle[] = []
  private coinsList: Coin[] = []
  private questionIcons: QuestionIcon[] = []
  private scenery: THREE.Object3D[] = []
  private props: THREE.Object3D[] = []
  private dashes: THREE.Object3D[] = []

  private phase: Phase = 'ready'
  private lives = MAX_LIVES
  private score = 0
  private coinCount = 0
  private worldTime = 0
  private countdown = 3
  private countdownT = 0
  private nextQuestion = 0
  private rowDistance = 0
  private quietRows = 0

  private worldIndex = 0
  private worldCount = 3
  private stage: 'world' | 'final' = 'world'
  private finalTime = 0
  private gate: THREE.Object3D | null = null
  private gateSpawned = false
  private groundMat = new THREE.MeshLambertMaterial({ color: WORLD_THEMES[0].ground })
  private sidewalkMat = new THREE.MeshLambertMaterial({ color: WORLD_THEMES[0].sidewalk })
  private envCurrent = [0, 1, 2, 3].map(() => new THREE.Color())
  private envTarget = [0, 1, 2, 3].map(() => new THREE.Color())

  private lane = 1
  private x = 0
  private y = 0
  private vy = 0
  private slideT = 0
  private invuln = 0
  private doubleT = 0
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

  constructor(private container: HTMLElement, private cb: GameCallbacks) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.domElement.style.display = 'block'
    this.renderer.domElement.style.touchAction = 'none'
    container.appendChild(this.renderer.domElement)

    this.scene.background = new THREE.Color(0x8fd0ff)
    this.scene.fog = new THREE.Fog(0xf3dcae, 60, 175)
    this.scene.add(new THREE.HemisphereLight(0xfff4dc, 0x9a7c5a, 1.5))
    const sun = new THREE.DirectionalLight(0xfff1cf, 1.6)
    sun.position.set(-6, 14, 8)
    this.scene.add(sun)

    this.buildWorld()
    this.buildSky()
    this.scene.add(this.fillLight, this.fillLight.target)
    this.scene.add(this.player.root)
    this.scene.add(this.ali.root)
    const base = import.meta.env.BASE_URL
    loadMixamoCharacter({
      model: `${base}assets/models/ali/ali.fbx`,
      animations: {
        run: `${base}assets/models/anims/run.json`,
        idle: `${base}assets/models/anims/idle.json`,
        angry: `${base}assets/models/anims/ali-angry.json`,
      },
      frontImage: `${base}assets/models/ali/front.webp`,
      backImage: `${base}assets/models/ali/back.webp`,
      face: { src: `${base}assets/models/ali/face.webp`, offset: [312, 0], figureBox: [28, 32, 996, 1502] },
      height: 2.3,
    })
      .then((m) => {
        this.aliModel = m
        this.scene.add(m.root)
        this.ali.body.visible = false
        m.play('idle', 0)
      })
      .catch((e) => console.warn('ali model failed, keeping the placeholder', e))
      .finally(() => this.modelDone())
    loadMixamoCharacter({
      model: `${base}assets/models/teacher/teacher-uv.fbx`,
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
    })
      .then((m) => {
        this.playerModel = m
        this.scene.add(m.root)
        this.player.body.visible = false
        m.play('idle', 0)
      })
      .catch((e) => console.warn('teacher model failed, keeping the placeholder', e))
      .finally(() => this.modelDone())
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

  dispose(): void {
    cancelAnimationFrame(this.raf)
    this.resizeObserver.disconnect()
    this.container.removeEventListener('pointerdown', this.onPointerDown)
    this.container.removeEventListener('pointermove', this.onPointerMove)
    this.container.removeEventListener('pointerup', this.onPointerEnd)
    this.container.removeEventListener('pointercancel', this.onPointerEnd)
    window.removeEventListener('keydown', this.onKey)
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }

  start(worldCount = 3): void {
    this.worldCount = Math.max(1, Math.min(worldCount, WORLD_THEMES.length))
    this.reset()
    this.phase = 'countdown'
    this.countdown = 3
    this.countdownT = 0
    this.emit(true)
  }

  answerQuestion(correct: boolean): void {
    if (this.phase !== 'question') return
    // الإجابة الصحيحة: 100 نقطة ومكافأة. الإجابة الخاطئة أو انتهاء المهلة لا تخصم محاولة
    // (قرار المستخدم 13 ديسمبر)؛ فقط لا نقاط ولا مكافأة، ويكمل الجري.
    if (correct) {
      this.score += 100
      this.giveReward()
    }
    this.phase = 'running'
    this.speedFactor = 0.6
    this.emit(true)
  }

  // سقطة عادية قصيرة تخصم محاولة. إذا نفدت المحاولات يمسك محمد علي بالمدرس (لقطة الإمساك) ثم تنتهي الجولة
  private startStumble(): void {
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

  // سحب عشوائي بالتساوي؛ تُستبعد المحاولة الإضافية إذا كان الرصيد كاملًا
  private giveReward(): void {
    const pool: RewardKind[] = this.lives < MAX_LIVES ? ['double', 'life', 'shield'] : ['double', 'shield']
    const kind = pool[Math.floor(Math.random() * pool.length)]
    if (kind === 'double') this.doubleT = DOUBLE_SECONDS
    else if (kind === 'life') this.lives = Math.min(MAX_LIVES, this.lives + 1)
    else this.shieldT = SHIELD_SECONDS
    this.cb.onReward(kind)
  }

  // النقاط المكتسبة تتضاعف أثناء مكافأة الدبل
  private addScore(points: number): void {
    this.score += this.doubleT > 0 ? points * 2 : points
  }

  // ---------- العوالم والبوابات ----------
  private setTheme(index: number, instant: boolean): void {
    const t = WORLD_THEMES[Math.min(index, WORLD_THEMES.length - 1)]
    const colors = [t.sky, t.fog, t.ground, t.sidewalk]
    colors.forEach((c, i) => {
      this.envTarget[i].set(c)
      if (instant) this.envCurrent[i].copy(this.envTarget[i])
    })
    if (instant) this.applyEnv()
  }

  private updateEnv(dt: number): void {
    const k = Math.min(1, dt * 2.5)
    for (let i = 0; i < 4; i++) this.envCurrent[i].lerp(this.envTarget[i], k)
    this.applyEnv()
    this.driftClouds(dt)
  }

  private applyEnv(): void {
    const [sky, fog, ground, sidewalk] = this.envCurrent
    ;(this.scene.background as THREE.Color).copy(sky)
    ;(this.scene.fog as THREE.Fog).color.copy(fog)
    this.groundMat.color.copy(ground).lerp(WHITE, 0.78)
    this.sidewalkMat.color.copy(sidewalk).lerp(WHITE, 0.78)
    this.applySkyColors()
  }

  // ---------- السماء ----------
  // قبة بتدرج لوني (أزرق عميق في الأعلى، لون السماء في الوسط، ولون الضباب عند الأفق ليذوب مع
  // المباني البعيدة) + شمس بهالة + سحب ناعمة تتحرك ببطء. تتبع الكاميرا فلا يظهر لها منظور.
  private buildSky(): void {
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color(0x3d86d8) },
        mid: { value: new THREE.Color(0x8fd0ff) },
        horizon: { value: new THREE.Color(0xf3dcae) },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 top; uniform vec3 mid; uniform vec3 horizon;
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y, 0.0, 1.0);
          vec3 c = mix(horizon, mid, smoothstep(0.0, 0.16, h));
          c = mix(c, top, smoothstep(0.1, 0.7, h));
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    })
    const dome = new THREE.Mesh(new THREE.SphereGeometry(215, 32, 16), this.skyMat)
    dome.renderOrder = -10
    this.skyGroup.add(dome)

    const sun = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true }),
    )
    sun.position.set(-45, 52, -128)
    sun.scale.set(95, 95, 1)
    this.skyGroup.add(sun)

    for (let v = 0; v < 3; v++) {
      const mat = new THREE.SpriteMaterial({ map: cloudTexture(v + 1), depthWrite: false, fog: false, transparent: true, opacity: 0.92 })
      this.cloudMats.push(mat)
    }
    const rnd = (a: number): number => {
      const s = Math.sin(a * 91.7) * 43758.5453
      return s - Math.floor(s)
    }
    for (let i = 0; i < 12; i++) {
      const s = new THREE.Sprite(this.cloudMats[i % 3])
      const size = 46 + rnd(i + 1) * 40
      s.scale.set(size, size * 0.45, 1)
      s.userData = { az: -1.35 + (i / 12) * 2.7, el: 0.13 + rnd(i + 7) * 0.42, speed: 0.004 + rnd(i + 3) * 0.006 }
      this.skyGroup.add(s)
      this.clouds.push(s)
    }
    this.scene.add(this.skyGroup)
    this.applySkyColors()
  }

  private applySkyColors(): void {
    if (!this.skyMat) return
    const [sky, fog] = this.envCurrent
    const u = this.skyMat.uniforms
    ;(u.mid.value as THREE.Color).copy(sky)
    ;(u.horizon.value as THREE.Color).copy(fog)
    const hsl = { h: 0, s: 0, l: 0 }
    sky.getHSL(hsl)
    ;(u.top.value as THREE.Color).setHSL(hsl.h, Math.min(1, hsl.s * 1.15), Math.max(0.2, hsl.l - 0.22))
    for (const m of this.cloudMats) m.color.setRGB(1, 1, 1).lerp(fog, 0.3)
  }

  private driftClouds(dt: number): void {
    const R = 138
    for (const c of this.clouds) {
      const d = c.userData as { az: number; el: number; speed: number }
      d.az += d.speed * dt
      if (d.az > 1.5) d.az = -1.5
      c.position.set(R * Math.sin(d.az) * Math.cos(d.el), R * Math.sin(d.el), -R * Math.cos(d.az) * Math.cos(d.el))
    }
  }

  private speedAt(worldTime: number): number {
    if (this.stage === 'final') return worldSpeed(this.worldCount - 1, WORLD_SECONDS) * 1.05
    return worldSpeed(this.worldIndex, worldTime)
  }

  // المسافة التي سيقطعها العالم حتى الوصول للحظة target، بحسب منحنى تسارع السرعة المتوقع
  private predictDistance(target: number): number {
    let dist = 0
    let factor = this.speedFactor
    for (let t = this.worldTime; t < target; t += 0.1) {
      factor = Math.min(1, factor + 0.1 / 3.5)
      dist += this.speedAt(t) * factor * 0.1
    }
    return dist
  }

  private spawnGate(z: number): void {
    const isLast = this.worldIndex + 1 >= this.worldCount
    const label = isLast ? 'التحدي الأخير' : WORLD_THEMES[this.worldIndex + 1].name
    // نخلي محيط البوابة خاليًا من العوائق والعملات والأسئلة
    const clear = (m: THREE.Object3D): boolean => {
      const near = Math.abs(m.position.z - z) < 12
      if (near) this.scene.remove(m)
      return !near
    }
    this.obstacles = this.obstacles.filter((o) => clear(o.mesh))
    this.coinsList = this.coinsList.filter((c) => clear(c.mesh))
    this.questionIcons = this.questionIcons.filter((q) => clear(q.mesh))
    const mesh = buildGate(label)
    mesh.position.set(0, 0, z)
    this.scene.add(mesh)
    this.gate = mesh
    this.gateSpawned = true
  }

  // اللاعب عبر البوابة: ننتقل للعالم التالي (أو للتحدي الأخير) بلا توقف
  private passGate(): void {
    if (this.gate) this.scene.remove(this.gate)
    this.gate = null
    this.gateSpawned = false
    this.quietRows = 2
    if (this.worldIndex + 1 < this.worldCount) {
      this.worldIndex += 1
      this.worldTime = 0
      this.nextQuestion = 0
      this.setTheme(this.worldIndex, false)
    } else {
      this.stage = 'final'
      this.finalTime = 0
      this.nextQuestion = 99
      this.rowDistance = 0
    }
    this.emit(true)
  }

  // ---------- العالم ----------
  // نسيج أرضية متكرر (يتحرك بإزاحة الإحداثيات مع سرعة العالم): tile = طول البلاطة بوحدات العالم
  private tileTexture(file: string, tile: number, width: number): THREE.Texture {
    const tex = loader.load(assetUrl(file))
    tex.colorSpace = THREE.SRGBColorSpace
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping
    tex.anisotropy = 8
    tex.repeat.set(width / tile, 320 / tile)
    return tex
  }
  private scrolls: Array<{ tex: THREE.Texture; tile: number }> = []
  private backdrop: THREE.Mesh | null = null
  private playerShadow = buildShadow(1.4, 1.0, 0.05, 0.9)

  private buildWorld(): void {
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
    const bdTex = loader.load('/assets/world/backdrop-citadel.webp')
    bdTex.colorSpace = THREE.SRGBColorSpace
    const bd = new THREE.Mesh(
      new THREE.PlaneGeometry(200, 100),
      new THREE.MeshBasicMaterial({ map: bdTex, transparent: true, fog: false, depthWrite: false }),
    )
    bd.position.set(0, 47, -198)
    bd.renderOrder = -1
    this.scene.add(bd)
    this.backdrop = bd
    this.scene.add(this.playerShadow)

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
    for (let i = 0; i < DASH_COUNT; i++) {
      for (const x of [-1, 1]) {
        const d = part(box, 0x8d6c4c, 0.14, 0.04, 2.4, x, 0.02, 28 - i * 7)
        this.scene.add(d)
        this.dashes.push(d)
      }
    }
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
        this.scene.add(plane)
        this.scenery.push(plane)
      }
    }
  }

  private reset(): void {
    for (const o of this.obstacles) this.scene.remove(o.mesh)
    for (const c of this.coinsList) this.scene.remove(c.mesh)
    for (const q of this.questionIcons) this.scene.remove(q.mesh)
    if (this.gate) this.scene.remove(this.gate)
    this.gate = null
    this.gateSpawned = false
    this.worldIndex = 0
    this.stage = 'world'
    this.finalTime = 0
    this.setTheme(0, true)
    this.obstacles = []
    this.coinsList = []
    this.questionIcons = []
    this.phase = 'ready'
    this.lives = MAX_LIVES
    this.score = 0
    this.coinCount = 0
    this.worldTime = 0
    this.nextQuestion = 0
    this.bumpT = -1
    this.bumpCool = 0
    this.bumpDir = 0
    // صفوف عوائق أولية: أول صف يصل بعد FIRST_ROW_SECONDS من بدء الجري (قبل أول سؤال)، وتتوالى بنفس الفاصل
    // حتى مسافة الظهور؛ ثم يكمل التوليد المعتاد بفاصل متصل (rowDistance يحفظ الفرق عن SPAWN_Z)
    this.quietRows = 0
    this.rowDistance = 0
    {
      let z = -this.predictDistance(FIRST_ROW_SECONDS)
      let last = z
      for (; z > SPAWN_Z; z -= ROW_GAP) {
        this.spawnRow(z)
        last = z
      }
      this.rowDistance = last - SPAWN_Z
    }
    this.lane = 1
    this.x = 0
    this.y = 0
    this.vy = 0
    this.slideT = 0
    this.invuln = 0
    this.doubleT = 0
    this.shieldT = 0
    this.stumbleT = 0
    this.speedFactor = 0.5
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

  private canControl(): boolean {
    return this.phase === 'running' || this.phase === 'countdown'
  }
  private moveLane(dir: number): void {
    if (!this.canControl()) return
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
  private bumpCool = 0
  private startBump(dir: number): void {
    if (this.phase !== 'running' || this.bumpT >= 0 || this.bumpCool > 0) return
    this.bumpT = 0
    this.bumpDir = dir
    this.bumpCool = BUMP_COOLDOWN
    if (this.aliMode === 'gone') {
      const a = this.ali
      this.aliMode = 'bump'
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
    return this.bumpT >= 0 && this.bumpT < BUMP_STAGGER ? Math.sin((Math.PI * this.bumpT) / BUMP_STAGGER) : 0
  }
  private jump(): void {
    if (!this.canControl() || this.y > 0.01) return
    this.vy = JUMP_VELOCITY
    this.slideT = 0
  }
  private slide(): void {
    if (!this.canControl()) return
    if (this.y > 0.01) this.vy = -16
    this.slideT = SLIDE_SECONDS
  }

  // ---------- الحلقة ----------
  private frame = (now: number): void => {
    const dt = Math.min(0.05, (now - this.last) / 1000)
    this.last = now
    this.update(dt)
    this.hideIntroModels()
    this.renderer.render(this.scene, this.camera)
    this.raf = requestAnimationFrame(this.frame)
  }

  // وضع صور المشاهد: لقطة البداية تعرضها الواجهة كصورة، فنخفي المجسمين خلفها ولا نقرّب الكاميرا
  private sceneMode = true
  setSceneMode(on: boolean): void {
    this.sceneMode = on
  }
  private hideIntroModels(): void {
    const catchCards = this.phase === 'stumble' && this.catching && this.stumbleT >= 0.9
    if (!this.sceneMode || (this.phase !== 'ready' && !catchCards)) return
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
    if (this.bumpCool > 0) this.bumpCool -= dt
    if (this.bumpT >= 0) {
      this.bumpT += dt
      if (this.bumpT >= BUMP_TOTAL) this.endBump()
    }
    // التعثر يبطّئ الجري لحظة فيقترب محمد علي
    const speed = moving ? this.speedAt(this.worldTime) * this.speedFactor * (1 - 0.35 * this.bumpPulse()) : 0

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
        }
      }
    }

    if (moving) {
      if (this.stage === 'world') this.worldTime += dt
      else this.finalTime += dt
      // معدل السكور: 10 نقاط/ثانية في العالم الأول ويزيد نقطتين مع كل عالم تالٍ
      this.addScore((10 + 2 * Math.min(this.worldIndex, this.worldCount - 1)) * dt)
      if (this.doubleT > 0) this.doubleT = Math.max(0, this.doubleT - dt)
      if (this.shieldT > 0) this.shieldT = Math.max(0, this.shieldT - dt)
      this.runPhase += dt * (6 + speed * 0.45)
      this.spawn(speed, dt)
      this.collide()
      if (this.gate && this.gate.position.z >= 0) this.passGate()
      if (this.stage === 'final' && this.finalTime >= FINAL_SECONDS) this.phase = 'complete'
    }

    this.updateEnv(dt)
    this.movePlayer(dt)
    this.moveWorld(speed, dt)
    this.animatePlayer(dt)
    this.syncPlayerModel(dt, speed)
    this.updateAli(dt)
    this.updateCamera(dt)
    this.emit(false)
  }

  private movePlayer(dt: number): void {
    const targetX = LANES[this.lane]
    this.x += (targetX - this.x) * Math.min(1, dt * 14)
    if (this.phase === 'running' || this.phase === 'countdown') {
      if (this.y > 0 || this.vy > 0) {
        this.vy -= GRAVITY * dt
        this.y += this.vy * dt
        if (this.y <= 0) {
          this.y = 0
          this.vy = 0
        }
      }
      if (this.slideT > 0) this.slideT -= dt
    }
    if (this.invuln > 0) this.invuln -= dt
    this.player.root.position.x = this.x
    // ظل المدرس يبقى على الأرض ويصغر كلما ارتفع في القفز
    const lift = 1 / (1 + this.y * 0.6)
    this.playerShadow.position.set(this.x, 0.05, 0.1)
    this.playerShadow.scale.set(1.4 * lift, 1.0 * lift, 1)
    this.playerShadow.visible = this.phase === 'running' || this.phase === 'countdown' || this.phase === 'question'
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
    if (this.y > 0.02) {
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
    const airborne = this.y > 0.02 && (this.phase === 'running' || this.phase === 'countdown')
    let key: string
    if (this.phase === 'stumble') {
      if (!this.catching) key = t < 0.65 ? 'trip' : 'run'
      else if (t < 0.5) key = 'trip'
      else key = t < CATCH_RELEASE_AT ? 'dejected' : 'idle'
    } else if (airborne) key = 'jump'
    else if (this.slideT > 0) key = 'slide'
    else if (this.phase === 'running') key = 'run'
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
          m.play('slide', 0.05, { once: true, timeScale: m.actions.slide.getClip().duration / SLIDE_SECONDS, restart: true })
          break
        // بعد السقوط ينهض بمزج أبطأ حتى لا يقفز فجأة من الاستلقاء للجري
        case 'run': m.play('run', prev === 'trip' ? 0.3 : 0.15, { restart: true }); break
        default: m.play('idle', 0.2, { restart: true })
      }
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
      if (e < 0.45) z = 9 - 6 * ease(e / 0.45)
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
    if (this.backdrop) this.backdrop.visible = this.worldIndex === 0
    for (const o of this.obstacles) o.mesh.position.z += dz
    for (const c of this.coinsList) {
      c.mesh.position.z += dz
      // السبرايت لا يدور، فنحاكي دوران العملة بتضييق عرضها
      c.spin += dt * 4
      c.mesh.scale.x = 0.3 + 0.7 * Math.abs(Math.cos(c.spin))
    }
    for (const q of this.questionIcons) {
      q.mesh.position.z += dz
      q.mesh.rotation.y += dt * 2
      q.mesh.position.y = 1.6 + Math.sin(performance.now() / 300) * 0.15
    }
    if (this.gate) this.gate.position.z += dz
    for (const s of this.scenery) {
      s.position.z += dz
      if (s.position.z > FACADE_START_Z + FACADE_SIZE) s.position.z -= FACADE_COUNT * FACADE_SIZE
    }
    for (const p of this.props) {
      p.position.z += dz
      if (p.position.z > 40) p.position.z -= PROP_COUNT * 14
    }
    for (const d of this.dashes) {
      d.position.z += dz
      if (d.position.z > 31) d.position.z -= DASH_COUNT * 7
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
    const target = QUESTION_TIMES[this.nextQuestion]
    if (this.stage === 'world' && target !== undefined) {
      const dist = this.predictDistance(target)
      if (dist <= Math.abs(SPAWN_Z)) {
        this.spawnQuestion(this.nextQuestion, -dist)
        this.nextQuestion += 1
        this.quietRows = 2
      }
    }
    if (this.stage === 'world' && !this.gateSpawned) {
      const dist = this.predictDistance(WORLD_SECONDS)
      if (dist <= Math.abs(SPAWN_Z)) this.spawnGate(-dist)
    }

    const gap = this.stage === 'final' ? ROW_GAP_FINAL : ROW_GAP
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
    const free = [0, 1, 2].filter((l) => !this.laneBusy(l, z, 10))
    const pool = free.length ? free : [1]
    const lane = pool[Math.floor(Math.random() * pool.length)]
    // لو كل المسارات مشغولة، نزيل عوائق المسار المختار حول الأيقونة
    this.obstacles = this.obstacles.filter((o) => {
      const clash = Math.abs(o.mesh.position.x - LANES[lane]) < 0.5 && Math.abs(o.mesh.position.z - z) < 10
      if (clash) this.scene.remove(o.mesh)
      return !clash
    })
    const mesh = buildQuestionIcon()
    mesh.position.set(LANES[lane], 1.6, z)
    this.scene.add(mesh)
    this.questionIcons.push({ mesh, index })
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
      this.coinsList.push({ mesh, taken: false, spin: Math.random() * Math.PI })
    }
  }

  // تحدي عوائق نهائي: عوائق فقط، صفوف أكثف، ومسار واحد حر في أغلب الصفوف
  private spawnFinalRow(z: number): void {
    if (this.quietRows > 0) {
      this.quietRows -= 1
      return
    }
    const kinds: ObstacleKind[] = ['crate', 'barrier', 'cart']
    const pick = (): ObstacleKind => kinds[Math.floor(Math.random() * kinds.length)]
    if (Math.random() < 0.2) {
      const kind: ObstacleKind = Math.random() < 0.5 ? 'crate' : 'barrier'
      for (let l = 0; l < 3; l++) this.addObstacle(kind, l, z)
      return
    }
    const free = Math.floor(Math.random() * 3)
    for (let l = 0; l < 3; l++) if (l !== free) this.addObstacle(pick(), l, z)
  }

  private spawnRow(z: number): void {
    if (this.stage === 'final') {
      this.spawnFinalRow(z)
      return
    }
    const lane = Math.floor(Math.random() * 3)
    // حول البوابة نكتفي بالعملات
    const nearGate = this.gate !== null && Math.abs(z - this.gate.position.z) < 12
    if (this.quietRows > 0 || nearGate) {
      if (this.quietRows > 0) this.quietRows -= 1
      this.addCoins(lane, z, 3)
      return
    }
    this.spawnRowNormal(lane, z)
  }

  private spawnRowNormal(lane: number, z: number): void {
    const roll = Math.random()
    if (roll < 0.3) {
      this.addCoins(lane, z, 5)
    } else if (roll < 0.55) {
      this.addObstacle('crate', lane, z)
      this.addCoins((lane + 1) % 3, z, 4)
    } else if (roll < 0.7) {
      for (let l = 0; l < 3; l++) this.addObstacle('crate', l, z)
    } else if (roll < 0.85) {
      this.addObstacle('barrier', lane, z)
      this.addObstacle('cart', (lane + 1) % 3, z)
    } else {
      for (let l = 0; l < 3; l++) this.addObstacle('barrier', l, z)
    }
  }

  // ---------- التصادم ----------
  private collide(): void {
    const height = this.slideT > 0 ? SLIDE_HEIGHT : STAND_HEIGHT
    for (const c of this.coinsList) {
      if (c.taken) continue
      const p = c.mesh.position
      if (Math.abs(p.x - this.x) < 0.9 && Math.abs(p.z) < 0.9 && this.y < 1.9 && this.y + height > 0.7) {
        c.taken = true
        this.coinCount += 1
        this.scene.remove(c.mesh)
      }
    }
    this.coinsList = this.coinsList.filter((c) => !c.taken)

    for (const q of this.questionIcons) {
      const p = q.mesh.position
      if (Math.abs(p.x - this.x) < 1 && Math.abs(p.z) < 1) {
        this.scene.remove(q.mesh)
        this.questionIcons = this.questionIcons.filter((i) => i !== q)
        this.phase = 'question'
        this.cb.onQuestion(q.index)
        this.emit(true)
        return
      }
    }

    if (this.invuln > 0) return
    for (const o of this.obstacles) {
      const p = o.mesh.position
      if (Math.abs(p.x - this.x) > 1.0 || Math.abs(p.z) > o.depth / 2 + 0.3) continue
      const hit =
        o.kind === 'barrier' ? this.slideT <= 0 && this.y < OBSTACLE_HEIGHT.barrier : this.y < OBSTACLE_HEIGHT[o.kind]
      if (hit && this.shieldT > 0) {
        // الدرع يمتص اصطدامًا واحدًا ثم يختفي (والعائق يتحطم)
        this.scene.remove(o.mesh)
        this.obstacles = this.obstacles.filter((x) => x !== o)
        this.shieldT = 0
        this.invuln = 0.6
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
      score: Math.floor(this.score),
      coins: this.coinCount,
      worldTime: Math.min(WORLD_SECONDS, Math.floor(this.worldTime)),
      countdown: this.countdown,
      doubleLeft: Math.ceil(this.doubleT),
      shieldLeft: Math.ceil(this.shieldT),
      loading: this.pendingModels > 0,
      worldIndex: this.worldIndex,
      worldCount: this.worldCount,
      worldName: WORLD_THEMES[Math.min(this.worldIndex, WORLD_THEMES.length - 1)].name,
      final: this.stage === 'final',
      finalLeft: Math.max(0, Math.ceil(FINAL_SECONDS - this.finalTime)),
      catchT: this.phase === 'stumble' && this.catching ? Math.floor(this.stumbleT * 10) / 10 : -1,
      bumpT: this.bumpT >= 0 && this.aliMode === 'bump' ? Math.floor(this.bumpT * 10) / 10 : -1,
    }
    const key = JSON.stringify(hud)
    if (!force && key === this.lastHud) return
    this.lastHud = key
    this.cb.onHud(hud)
  }

  private resize(): void {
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
      worldTime: this.worldTime,
      obstacles: this.obstacles.length,
      coins: this.coinsList.length,
      questions: this.questionIcons.length,
    }
  }
}

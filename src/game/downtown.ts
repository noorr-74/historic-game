// شارع الوحدة التانية: وسط البلد (1923–1952) بمجسمات حقيقية.
// الواجهات صور مفرودة من شات (أمر 023، design/units/unit-2/street)، وهنا بنعمل منها عمق: الشبابيك غايرة لجوه،
// والشيش والكرانيش والمحل طالعين لبره، وفوقهم بلكونات وتندات وقطع واقفة على الرصيف.
// كل حتة (block) بتتجمع في مجسم واحد لكل خامة، والضل محسوب جوه ألوان النقط، عشان تفضل خفيفة على الموبايل.
import * as THREE from 'three'
import { withRetry } from './retry'

export const BLOCK_LENGTH = 28
export const BLOCK_COUNT = 8
export const BLOCK_START_Z = 42
const VARIANTS = 3
const DIR = '/assets/unit-2/'

type MatKey = 'star' | 'gstone' | 'towerLow' | 'towerUp' | 'door' | 'muq' | 'frame' | 'dome' | 'sign' | 'leaf' | 'a' | 'b' | 'side' | 'iron' | 'kiosk' | 'road' | 'flag' | 'plain' | 'shadow' | 'spill'

const loader = new THREE.ImageLoader()
function texture(file: string, repeat = false): THREE.Texture {
  const t = new THREE.Texture()
  withRetry(() => loader.loadAsync(DIR + file)).then(
    (img) => {
      t.image = img
      t.needsUpdate = true
    },
    () => console.warn(`street image failed: ${file}`),
  )
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

// المتصفح رفض لوحة رسم (ذاكرة الموبايل مليانة): لون سادة بدل الرسمة، واللعبة تكمّل
function plainTexture(color: number): THREE.Texture {
  const t = new THREE.DataTexture(new Uint8Array([color >> 16, (color >> 8) & 255, color & 255, color ? 255 : 0]), 1, 1)
  t.colorSpace = THREE.SRGBColorSpace
  t.needsUpdate = true
  return t
}

// علم مملكة مصر: أخضر، هلال أبيض جواه 3 نجوم (بيترسم بالكود)
function flagTexture(): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = 384
  c.height = 256
  const g = c.getContext('2d')
  if (!g) return plainTexture(0x0c6b3a)
  const green = '#0c6b3a'
  g.fillStyle = green
  g.fillRect(0, 0, 384, 256)
  g.fillStyle = '#fff'
  g.beginPath()
  g.arc(170, 128, 78, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = green
  g.beginPath()
  g.arc(196, 128, 64, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#fff'
  for (const [x, y] of [[190, 88], [222, 128], [190, 168]]) {
    g.beginPath()
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 6.5 : 16
      const a = -Math.PI / 2 + (i * Math.PI) / 5
      g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r)
    }
    g.fill()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

let mats: Record<MatKey, THREE.MeshBasicMaterial> | null = null

// ---------- نور الشبابيك بالليل ----------
// لكل واجهة خريطة نور صغيرة بنفس مقاس الصورة: مكان الإزاز اللي منوّر وقوته ولونه. النور بيظهر مع الليل بس،
// وبيتضرب في الصورة نفسها، فالستاير والبراويز بتفضل باينة قدامه زي أوضة منوّرة بجد
const nightLight = { value: 0 }
type Lit = [x0: number, y0: number, x1: number, y1: number, power: number, color?: string]
const WARM = '255,190,96'
const AMBER = '255,158,66'
const PALE = '255,220,160'

function glowTexture(lit: Lit[], arched = false): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 768
  const g = c.getContext('2d')
  if (!g) return plainTexture(0)
  g.scale(0.5, 0.5)
  const path = (x0: number, y0: number, x1: number, y1: number): void => {
    g.beginPath()
    if (!arched || y0 > 1106) g.rect(x0, y0, x1 - x0, y1 - y0)
    else {
      const r = (x1 - x0) / 2
      g.arc(x0 + r, y0 + r, r, Math.PI, 0)
      g.lineTo(x1, y1)
      g.lineTo(x0, y1)
    }
    g.fill()
  }
  g.fillStyle = '#000'
  g.fillRect(0, 0, 1024, 1536)
  g.globalCompositeOperation = 'lighter'
  for (const [x0, y0, x1, y1, power, color = WARM] of lit) {
    // هالة خفيفة على البرواز والحيطة حوالين الشباك
    const [cx, cy, r] = [(x0 + x1) / 2, (y0 + y1) / 2, Math.max(x1 - x0, y1 - y0) * 0.95]
    const halo = g.createRadialGradient(cx, cy, r * 0.3, cx, cy, r)
    halo.addColorStop(0, `rgba(${color},${0.2 * power})`)
    halo.addColorStop(1, `rgba(${color},0)`)
    g.fillStyle = halo
    g.fillRect(cx - r, cy - r, r * 2, r * 2)
    g.fillStyle = `rgba(${color},${0.8 * power})`
    path(x0, y0, x1, y1)
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 4
  return t
}

/** يضيف خريطة النور لخامة: النور بيتجمع فوق لون الليل، ومش بيتأثر بتلوين المرحلة */
function litMaterial(m: THREE.MeshBasicMaterial, glow: THREE.Texture): THREE.MeshBasicMaterial {
  m.onBeforeCompile = (s) => {
    s.uniforms.glowMap = { value: glow }
    s.uniforms.nightLight = nightLight
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D glowMap;\nuniform float nightLight;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 roomLight = texture2D( glowMap, vMapUv ).rgb * nightLight;
        diffuseColor.rgb += roomLight * ( sampledDiffuseColor.rgb * 2.6 + 0.2 );`,
      )
  }
  m.customProgramCacheKey = () => 'lit'
  return m
}

/** إزاز اللمبات: لون نقطته متضروب في BULB، والخامة بتعرفه من كده وبتولّعه بالليل بدل ما يغمق (من غير خامة زيادة) */
const BULB = 8
function bulbMaterial(m: THREE.MeshBasicMaterial): THREE.MeshBasicMaterial {
  m.onBeforeCompile = (s) => {
    s.uniforms.nightLight = nightLight
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float nightLight;').replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      if ( vColor.r > 3.0 ) diffuseColor.rgb = vColor.rgb / ${BULB.toFixed(1)} * mix( diffuse, vec3( 1.25, 1.12, 0.92 ), nightLight );`,
    )
  }
  m.customProgramCacheKey = () => 'bulb'
  return m
}

// بقعة نور دافية على الرصيف قدام المحلات
function spillTexture(): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')
  if (!g) return plainTexture(0)
  const r = g.createRadialGradient(64, 64, 4, 64, 64, 64)
  r.addColorStop(0, 'rgba(255,176,84,1)')
  r.addColorStop(0.5, 'rgba(255,160,70,0.42)')
  r.addColorStop(1, 'rgba(255,150,60,0)')
  g.fillStyle = r
  g.fillRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

// أنهي شبابيك منوّرة (من فوق لتحت، ومن الشمال لليمين). الباقي مطفي: ناس نايمة
const windowsOf = (x0: number, y0: number, x1: number, y1: number, on: Array<[number, string?]>): Lit[] =>
  on.flatMap(([power, color], i): Lit[] => {
    const [dx, dy] = [[0, 341, 683][i % 3], [-737, -368, 0][Math.floor(i / 3)]]
    return power ? [[x0 + dx, y0 + dy, x1 + dx, y1 + dy, power, color]] : []
  })
const GLOW_A = (): Lit[] => [
  ...windowsOf(104, 824, 244, 1054, [[1], [0], [0.8, PALE], [0], [0.95, AMBER], [1], [0.85, AMBER], [1, PALE], [0]]),
  [84, 1198, 330, 1420, 1],
  [396, 1200, 628, 1420, 0.85],
  [694, 1198, 940, 1420, 1],
]
const GLOW_B = (): Lit[] => [
  ...windowsOf(104, 802, 244, 1054, [[0], [0.9, PALE], [0], [0.95], [0], [0.75, AMBER], [1, PALE], [0.8], [0]]),
  [84, 1200, 366, 1452, 0.95],
  [424, 1210, 600, 1420, 0.7, PALE],
  [658, 1200, 940, 1452, 0.95],
]
const GLOW_SIDE = (): Lit[] => [
  [708, 96, 836, 326, 0.95],
  [190, 454, 322, 690, 0.8, AMBER],
  [708, 822, 836, 1054, 0.9, PALE],
]
const GLOW_TOWER = (): Lit[] => [
  [280, 268, 436, 628, 0.9, AMBER],
  [586, 268, 742, 628, 0.9, AMBER],
  [348, 965, 677, 1408, 1],
]
function materials(): Record<MatKey, THREE.MeshBasicMaterial> {
  if (mats) return mats
  const m = (p: THREE.MeshBasicMaterialParameters): THREE.MeshBasicMaterial =>
    new THREE.MeshBasicMaterial({ vertexColors: true, ...p })
  mats = {
    a: litMaterial(m({ map: texture('building-a.webp', true) }), glowTexture(GLOW_A())),
    b: litMaterial(m({ map: texture('building-b.webp', true) }), glowTexture(GLOW_B(), true)),
    side: litMaterial(m({ map: texture('building-side.webp', true) }), glowTexture(GLOW_SIDE())),
    iron: m({ map: texture('iron-rail.webp', true), alphaTest: 0.35, side: THREE.DoubleSide }),
    kiosk: litMaterial(m({ map: texture('kiosk.webp') }), glowTexture([[60, 40, 964, 1010, 0.55]])),
    road: m({ map: texture('ground-basalt.webp', true) }),
    flag: m({ map: flagTexture(), side: THREE.DoubleSide }),
    star: m({ map: texture('star-mosaic.webp', true) }),
    gstone: m({ map: texture('gate-stone.webp', true) }),
    towerLow: m({ map: texture('tower-lower.webp'), side: THREE.DoubleSide }),
    towerUp: litMaterial(m({ map: texture('tower-upper.webp'), side: THREE.DoubleSide }), glowTexture(GLOW_TOWER(), true)),
    door: m({ map: texture('gate-door.webp'), side: THREE.DoubleSide }),
    muq: m({ map: texture('muqarnas-row.webp', true), alphaTest: 0.5, side: THREE.DoubleSide }),
    frame: m({ map: texture('sign-frame.webp'), alphaTest: 0.5 }),
    dome: m({ map: texture('dome-tile.webp', true) }),
    sign: m({ map: signTexture('الوحدة التانية') }),
    leaf: m({ map: leafTexture() }),
    plain: bulbMaterial(m({ side: THREE.DoubleSide })),
    shadow: m({ color: 0x1a0f08, transparent: true, depthWrite: false, opacity: 0.32 }),
    spill: m({ map: spillTexture(), transparent: true, depthWrite: false, opacity: 0, blending: THREE.AdditiveBlending, fog: false }),
  }
  return mats
}

// ورق شجر: لمسات فاتحة وغامقة بتتضرب في لون الشجرة
function leafTexture(): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')
  if (!g) return plainTexture(0xb9b9b9)
  g.fillStyle = '#b9b9b9'
  g.fillRect(0, 0, 256, 256)
  const r = (i: number): number => Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1
  for (let i = 0; i < 1500; i++) {
    const l = Math.round(135 + r(i) * 120)
    g.fillStyle = `rgb(${l},${l},${Math.round(l * 0.86)})`
    const [x, y, a] = [r(i + 0.3) * 256, r(i + 0.7) * 256, r(i + 0.9) * 6.28]
    for (const dx of [-256, 0, 256]) {
      g.beginPath()
      g.ellipse(x + dx, y, 9, 4.2, a, 0, 6.28)
      g.fill()
    }
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(2, 1.4)
  return t
}

// نسخة البعيد: نفس الشكل من غير التفاصيل الصغيرة (بتتبني مرة واحدة لكل حتة)
let low = false

// ---------- تجميع المجسمات ----------
const LIGHT = new THREE.Vector3(0.12, 0.78, 0.61).normalize()
const shadeOf = (n: THREE.Vector3): number => 0.6 + 0.42 * Math.max(0, n.dot(LIGHT)) + 0.08 * Math.max(0, n.y)

interface Bucket {
  pos: number[]
  uv: number[]
  col: number[]
  idx: number[]
}
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z)
const tmpC = new THREE.Color()

class Batch {
  private buckets = new Map<MatKey, Bucket>()
  /** مكان الرسم الحالي: كل القطع بتتحط بالنسبة له */
  at = new THREE.Matrix4()

  private bucket(key: MatKey): Bucket {
    let b = this.buckets.get(key)
    if (!b) this.buckets.set(key, (b = { pos: [], uv: [], col: [], idx: [] }))
    return b
  }

  /** مربع بأربع نقط (عكس عقارب الساعة من قدام) بلون/درجة واحدة أو درجة لكل نقطة */
  quad(key: MatKey, p: THREE.Vector3[], uv: number[], shade: number | number[] = 1, color = 0xffffff): void {
    const b = this.bucket(key)
    const base = b.pos.length / 3
    tmpC.set(color)
    p.forEach((v, i) => {
      const w = v.clone().applyMatrix4(this.at)
      const s = typeof shade === 'number' ? shade : shade[i]
      b.pos.push(w.x, w.y, w.z)
      b.uv.push(uv[i * 2], uv[i * 2 + 1])
      b.col.push(tmpC.r * s, tmpC.g * s, tmpC.b * s)
    })
    b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  /** أي شكل جاهز من three بلون واحد؛ الضل من اتجاه السطح */
  add(geo: THREE.BufferGeometry, color: number, m: THREE.Matrix4, opt: { key?: MatKey; flat?: number; tone?: (y: number) => number; tile?: number } = {}): void {
    const b = this.bucket(opt.key ?? 'plain')
    const base = b.pos.length / 3
    const pos = geo.getAttribute('position')
    const nor = geo.getAttribute('normal')
    const uv = geo.getAttribute('uv')
    const full = this.at.clone().multiply(m)
    const nm = new THREE.Matrix3().getNormalMatrix(full)
    const p = new THREE.Vector3()
    const n = new THREE.Vector3()
    tmpC.set(color)
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i)
      const tone = opt.tone ? opt.tone(p.y) : 1
      p.applyMatrix4(full)
      n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize()
      const s = (opt.flat ?? shadeOf(n)) * tone
      b.pos.push(p.x, p.y, p.z)
      // tile: الصورة بتتفرد على الشكل من بره بمقاس ثابت (وحدة العالم لكل تكرار)، فالحجر يفضل نفس الحجم على كل القطع
      if (opt.tile) {
        const [ax, ay, az] = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)]
        b.uv.push((ax > ay && ax > az ? p.z : p.x) / opt.tile, (ay >= ax && ay > az ? p.z : p.y) / opt.tile)
      } else b.uv.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0)
      b.col.push(tmpC.r * s, tmpC.g * s, tmpC.b * s)
    }
    const ix = geo.getIndex()
    if (ix) for (let i = 0; i < ix.count; i++) b.idx.push(base + ix.getX(i))
    else for (let i = 0; i < pos.count; i++) b.idx.push(base + i)
  }

  box(color: number, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0): void {
    this.add(BOX, color, new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), ry), V(w, h, d)))
  }

  build(): THREE.Group {
    const g = new THREE.Group()
    for (const [key, b] of this.buckets) {
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3))
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2))
      geo.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3))
      geo.setIndex(b.idx)
      const mesh = new THREE.Mesh(geo, materials()[key])
      if (key === 'shadow') mesh.renderOrder = 1
      if (key === 'spill') mesh.renderOrder = 2
      mesh.matrixAutoUpdate = false
      g.add(mesh)
    }
    return g
  }
}

const BOX = new THREE.BoxGeometry(1, 1, 1)
const move = (x: number, y: number, z: number, sx = 1, sy = sx, sz = sx, ry = 0, rx = 0, rz = 0): THREE.Matrix4 =>
  new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(sx, sy, sz))

// ---------- الواجهة: صورة + خريطة بروز ----------
const TW = 1024
const TH = 1536
const B_WIDTH = 8
const PX = B_WIDTH / TW // وحدة العالم لكل بكسل
// [x0, y0, x1, y1, البروز] بالبكسل من فوق. الموجب طالع لبره، والسالب غاير لجوه. اللي بعده بيغطي اللي قبله
type Relief = [number, number, number, number, number]
const COLS = [0, 341, 683]
const ROWS = [-737, -368, 0] // فروق الأدوار عن دور القياس (اللي فوق المحل على طول)

const repeatCols = (r: Relief[]): Relief[] => COLS.flatMap((dx) => r.map(([a, b, c, d, o]): Relief => [a + dx, b, c + dx, d, o]))

const WINDOW_A = repeatCols([
  [52, 762, 295, 806, 0.16], // تاج الشباك
  [35, 828, 92, 1056, 0.08], // شيش
  [250, 828, 307, 1056, 0.08],
  [102, 822, 245, 1056, -0.24], // الزجاج
  [57, 1057, 288, 1068, 0.2], // جلسة الشباك
])
const WINDOW_B = repeatCols([
  [47, 750, 297, 850, 0.08],
  [148, 743, 194, 795, 0.18], // مفتاح العقد
  [102, 800, 246, 855, 0],
  [52, 850, 102, 1056, 0.14], // عمودين جنب الشباك
  [246, 850, 296, 1056, 0.14],
  [102, 855, 246, 1056, -0.2],
  [50, 1057, 292, 1069, 0.22],
])
const SHOP_A: Relief[] = [
  [4, 1110, 1020, 1536, 0.12],
  [4, 1110, 1020, 1136, 0.3],
  [6, 1136, 68, 1536, 0.22],
  [956, 1136, 1018, 1536, 0.22],
  [340, 1136, 376, 1536, 0.2],
  [648, 1136, 684, 1536, 0.2],
  [82, 1196, 332, 1424, -0.2],
  [692, 1196, 942, 1424, -0.2],
  [395, 1196, 629, 1536, -0.35],
]
const SHOP_B: Relief[] = [
  [6, 1112, 1018, 1536, 0.12],
  [6, 1112, 1018, 1136, 0.3],
  [16, 1136, 70, 1536, 0.22],
  [954, 1136, 1008, 1536, 0.22],
  [80, 1196, 370, 1456, -0.25],
  [654, 1196, 944, 1456, -0.25],
  [420, 1204, 604, 1536, -0.35],
]

/** يفرد شريحة من الصورة (من texY0 لـ texY1) على الحيطة بالبروز بتاعها. bend: يلف الحيطة (برج الناصية) */
function slice(
  b: Batch,
  key: MatKey,
  relief: Relief[],
  texY0: number,
  texY1: number,
  y0: number,
  opt: { shift?: number; from?: number; to?: number; bend?: (x: number, z: number) => [number, number]; steps?: number } = {},
): void {
  const from = opt.from ?? 0
  const to = opt.to ?? TW
  const xs = new Set<number>([from, to])
  const ys = new Set<number>([texY0, texY1])
  const rs = (low ? [] : relief)
    .map(([a, c, d, e, o]): Relief => [a, c + (opt.shift ?? 0), d, e + (opt.shift ?? 0), o])
    .filter((r) => r[3] > texY0 && r[1] < texY1 && r[2] > from && r[0] < to)
  for (const r of rs) {
    xs.add(Math.max(from, r[0])).add(Math.min(to, r[2]))
    ys.add(Math.max(texY0, r[1])).add(Math.min(texY1, r[3]))
  }
  if (opt.steps) for (let i = 1; i < opt.steps; i++) xs.add(from + ((to - from) * i) / opt.steps)
  const X = [...xs].sort((p, q) => p - q)
  const Y = [...ys].sort((p, q) => p - q)
  const off = (cx: number, cy: number): number => {
    let o = 0
    for (const r of rs) if (cx > r[0] && cx < r[2] && cy > r[1] && cy < r[3]) o = r[4]
    return o
  }
  const place = (px: number, py: number, z: number): THREE.Vector3 => {
    const x = (px - TW / 2) * PX
    const y = y0 + (texY1 - py) * PX
    if (!opt.bend) return V(x, y, z)
    const [bx, bz] = opt.bend(px, z)
    return V(bx, y, bz)
  }
  const uvOf = (px: number, py: number): [number, number] => [px / TW, 1 - py / TH]
  const grid = Y.slice(0, -1).map((_, j) => X.slice(0, -1).map((__, i) => off((X[i] + X[i + 1]) / 2, (Y[j] + Y[j + 1]) / 2)))
  for (let j = 0; j < grid.length; j++) {
    for (let i = 0; i < grid[j].length; i++) {
      const o = grid[j][i]
      // نضم الخانات اللي جنب بعض بنفس البروز (إلا في الحيطة الملفوفة)
      let e = i
      if (!opt.bend) while (e + 1 < grid[j].length && grid[j][e + 1] === o) e++
      const [l, r, t, d] = [X[i], X[e + 1], Y[j], Y[j + 1]]
      const inner = o < 0 ? 0.86 : 1
      b.quad(key, [place(l, d, o), place(r, d, o), place(r, t, o), place(l, t, o)], [...uvOf(l, d), ...uvOf(r, d), ...uvOf(r, t), ...uvOf(l, t)], [inner, inner, o < 0 ? 0.7 : 1, o < 0 ? 0.7 : 1])
      i = e
    }
  }
  // الجوانب بين خانتين بروزهم مختلف: لونها من حافة القطعة الأعلى
  const EPS = 2
  for (let j = 0; j < grid.length; j++) {
    for (let i = 0; i + 1 < grid[j].length; i++) {
      const [p, q] = [grid[j][i], grid[j][i + 1]]
      if (p === q) continue
      const x = X[i + 1]
      const ux = p > q ? x - EPS : x + EPS
      const uv = [...uvOf(ux, Y[j + 1]), ...uvOf(ux, Y[j + 1]), ...uvOf(ux, Y[j]), ...uvOf(ux, Y[j])]
      const lo = Math.min(p, q)
      const hi = Math.max(p, q)
      const v = [place(x, Y[j + 1], hi), place(x, Y[j + 1], lo), place(x, Y[j], lo), place(x, Y[j], hi)]
      if (p < q) v.reverse()
      b.quad(key, v, p < q ? [...uv.slice(4), ...uv.slice(0, 4)] : uv, 0.74)
    }
  }
  for (let j = 0; j + 1 < grid.length; j++) {
    for (let i = 0; i < grid[j].length; i++) {
      const [up, dn] = [grid[j][i], grid[j + 1][i]]
      if (up === dn) continue
      const y = Y[j + 1]
      const uy = up > dn ? y - EPS : y + EPS
      const uv = [...uvOf(X[i], uy), ...uvOf(X[i + 1], uy), ...uvOf(X[i + 1], uy), ...uvOf(X[i], uy)]
      const v = [place(X[i], y, up), place(X[i + 1], y, up), place(X[i + 1], y, dn), place(X[i], y, dn)]
      // اللي فوق طالع: بنشوف بطنه (ضلمة). اللي تحت طالع: بنشوف وشه من فوق (منوّر)
      if (up > dn) v.reverse()
      b.quad(key, v, uv, up > dn ? 0.5 : 1.06)
    }
  }
}

const GROUND_H = (1536 - 1106) * PX
const FLOOR_H = 369 * PX

/** ضل ناعم على الحيطة تحت أي حاجة بارزة (يغمق من فوق ويخف لتحت) */
function wallShadow(b: Batch, x0: number, x1: number, top: number, h: number, z = 0.03): void {
  // الخامة بتضرب في لون النقطة، والشفافية ثابتة، فبنعملها 3 شرايط بتقصر
  for (let i = 0; i < 3; i++) {
    const hh = h * (1 - i * 0.3)
    b.quad('shadow', [V(x0, top - hh, z + i * 0.004), V(x1, top - hh, z + i * 0.004), V(x1, top, z + i * 0.004), V(x0, top, z + i * 0.004)], [0, 0, 1, 0, 1, 1, 0, 1])
  }
}

/** نور المحل على الرصيف قدامه (بيظهر بالليل بس) */
function shopSpill(b: Batch, w: number, z0 = -0.3, z1 = 3.6): void {
  if (!low) b.quad('spill', [V(-w / 2, 0.035, z1), V(w / 2, 0.035, z1), V(w / 2, 0.035, z0), V(-w / 2, 0.035, z0)], [0, 0, 1, 0, 1, 1, 0, 1])
}

const STONE = 0xf0d9b4
const STONE_B = 0xf2d6c4
const IRON = 0x20201f
const PLANT = 0x4f8a35

function balcony(b: Batch, x: number, y: number, w: number, stone: number): void {
  const d = 0.95
  b.box(stone, w, 0.16, d, x, y, d / 2)
  b.box(stone, w + 0.12, 0.07, d + 0.08, x, y + 0.1, d / 2 + 0.02)
  const n = low ? 0 : w > 4 ? 4 : 2
  for (let i = 0; i < n; i++) {
    const bx = x - w / 2 + 0.3 + ((w - 0.6) * i) / (n - 1)
    b.box(stone, 0.22, 0.22, 0.75, bx, y - 0.18, 0.38)
    b.box(stone, 0.22, 0.26, 0.42, bx, y - 0.4, 0.21)
  }
  const h = 0.92
  const y0 = y + 0.13
  const rail = (p: [THREE.Vector3, THREE.Vector3], len: number): void => {
    const [l, r] = p
    const u = len / 1.84
    b.quad('iron', [V(l.x, y0, l.z), V(r.x, y0, r.z), V(r.x, y0 + h, r.z), V(l.x, y0 + h, l.z)], [0, 0, u, 0, u, 1, 0, 1], 1.15)
  }
  const [xl, xr, z] = [x - w / 2 + 0.05, x + w / 2 - 0.05, d - 0.02]
  rail([V(xl, 0, z), V(xr, 0, z)], w)
  rail([V(xl, 0, 0), V(xl, 0, z)], d)
  rail([V(xr, 0, z), V(xr, 0, 0)], d)
  b.box(IRON, w, 0.06, 0.08, x, y0 + h, z)
  for (const s of [xl, xr]) b.box(IRON, 0.07, 0.06, d, s, y0 + h, d / 2)
  wallShadow(b, x - w / 2, x + w / 2, y - 0.08, 0.95)
}

const [BLOB, BLOB_LOW] = [2, 1].map((detail) => {
  const g = new THREE.IcosahedronGeometry(1, detail)
  // نخشّن الكرة شوية عشان تبان ورق شجر
  const p = g.getAttribute('position')
  const v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const k = 1 + 0.16 * Math.sin(v.x * 7 + v.y * 5) * Math.cos(v.z * 6 - v.y * 7)
    p.setXYZ(i, v.x * k, v.y * k, v.z * k)
  }
  return g
})
const leafTone = (y: number): number => 0.74 + 0.34 * (y * 0.5 + 0.5)
const blob = (b: Batch, color: number, x: number, y: number, z: number, r: number, ry = 0, fine = false): void =>
  b.add(fine && !low ? BLOB : BLOB_LOW, color, move(x, y, z, r, r * 0.86, r, ry), { key: 'leaf', tone: leafTone })

function awning(b: Batch, x: number, w: number, y: number, dark: number): void {
  const [d, drop, light] = [1.55, 0.72, 0xf6ead0]
  const n = Math.round(w / 0.42)
  for (let i = 0; i < n; i++) {
    const [l, r] = [x - w / 2 + (w * i) / n, x - w / 2 + (w * (i + 1)) / n]
    const c = i % 2 ? light : dark
    b.quad('plain', [V(l, y - drop, d), V(r, y - drop, d), V(r, y, 0.1), V(l, y, 0.1)], [0, 0, 0, 0, 0, 0, 0, 0], [0.96, 0.96, 1.05, 1.05], c)
    // الكشكشة اللي نازلة من قدام
    const m = (l + r) / 2
    const t = y - drop
    b.quad('plain', [V(l, t - 0.2, d), V(m, t - 0.32, d), V(r, t - 0.2, d), V(r, t, d)], [0, 0, 0, 0, 0, 0, 0, 0], 0.86, c)
    b.quad('plain', [V(l, t - 0.2, d), V(r, t, d), V(l, t, d), V(l, t, d)], [0, 0, 0, 0, 0, 0, 0, 0], 0.86, c)
  }
  for (const s of [-1, 1]) {
    const sx = x + (s * w) / 2
    b.quad('plain', [V(sx, y - drop - 0.2, d), V(sx, y - drop - 0.2, 0.1), V(sx, y, 0.1), V(sx, y - drop, d)], [0, 0, 0, 0, 0, 0, 0, 0], 0.72, dark)
  }
  wallShadow(b, x - w / 2, x + w / 2, y - 0.2, 1.5, 0.34)
}

interface BuildingOptions {
  floors: number
  depth?: number
  /** بلكونات: [الدور، العمود أو 'all'] */
  balconies?: Array<[number, number | 'all']>
  awningColor?: number
}

/** عمارة كاملة: وشها ناحية +z المحلي، ونصها عند x=0، والأرض y=0 */
function building(b: Batch, key: 'a' | 'b', o: BuildingOptions): void {
  const [win, shop, stone] = key === 'a' ? [WINDOW_A, SHOP_A, STONE] : [WINDOW_B, SHOP_B, STONE_B]
  slice(b, key, shop, 1106, 1536, 0)
  shopSpill(b, 9)
  for (let f = 0; f < o.floors; f++) {
    const shift = ROWS[2 - (f % 3)]
    slice(b, key, win, 737 + shift, 1106 + shift, GROUND_H + f * FLOOR_H, { shift })
    b.box(stone, B_WIDTH + 0.16, 0.13, 0.26, 0, GROUND_H + f * FLOOR_H, 0.06)
  }
  const H = GROUND_H + o.floors * FLOOR_H
  const D = o.depth ?? 9
  // الجنبين
  for (const s of [-1, 1]) {
    const x = (s * B_WIDTH) / 2
    for (let f = -1; f < o.floors; f++) {
      const [y0, y1] = f < 0 ? [0, GROUND_H] : [GROUND_H + f * FLOOR_H, GROUND_H + (f + 1) * FLOOR_H]
      const [v0, v1] = f < 0 ? [0, 0.28] : [0.28 + (f % 3) * 0.24, 0.28 + ((f % 3) + 1) * 0.24]
      const [za, zb] = s > 0 ? [0, -D] : [-D, 0]
      b.quad('side', [V(x, y0, za), V(x, y0, zb), V(x, y1, zb), V(x, y1, za)], [0, v0, D / 8, v0, D / 8, v1, 0, v1], 0.88, key === 'a' ? 0xffffff : 0xfff0ea)
    }
  }
  // كرنيش السطح: 3 درجات طالعة وسور فوقها
  for (const [h, out, y] of [[0.2, 0.22, 0.1], [0.16, 0.46, 0.28], [0.12, 0.62, 0.42]])
    b.box(stone, B_WIDTH + out * 2, h, D + out, 0, H + y, (out - D) / 2 + 0.12)
  if (!low) for (let i = 0; i < 13; i++) b.box(stone, 0.2, 0.18, 0.34, -B_WIDTH / 2 + 0.25 + i * 0.625, H - 0.06, 0.2)
  b.box(stone, B_WIDTH, 0.62, 0.3, 0, H + 0.78, -0.1)
  b.box(stone, B_WIDTH + 0.2, 0.12, 0.44, 0, H + 1.12, -0.1)
  for (const x of [-B_WIDTH / 2 + 0.3, 0, B_WIDTH / 2 - 0.3]) b.box(stone, 0.6, 0.86, 0.46, x, H + 0.9, -0.08)
  wallShadow(b, -B_WIDTH / 2, B_WIDTH / 2, H - 0.12, 0.6)
  // حجارة الأركان
  if (!low) for (const s of [-1, 1])
    for (let i = 0; i < o.floors * 5; i++)
      b.box(stone, i % 2 ? 0.34 : 0.46, 0.5, 0.12, s * (B_WIDTH / 2 - (i % 2 ? 0.12 : 0.18)), GROUND_H + 0.38 + i * (FLOOR_H / 5), 0.04)
  for (const [f, col] of o.balconies ?? []) {
    const y = GROUND_H + f * FLOOR_H + 0.18
    if (col === 'all') balcony(b, 0, y, 7.2, stone)
    else balcony(b, (COLS[col] + 173 - 512) * PX, y, 2.3, stone)
    if (low) continue
    if (col !== 'all') for (const s of [-0.75, 0.75]) blob(b, PLANT, (COLS[col] + 173 - 512) * PX + s, y + 0.45, 0.62, 0.34, s)
    else for (const s of [-3, -1.3, 1.3, 3]) blob(b, PLANT, s, y + 0.45, 0.62, 0.36, s)
  }
  if (o.awningColor !== undefined) awning(b, 0, 7.5, GROUND_H - 0.12, o.awningColor)
}

/** عمارة ضيقة بين اتنين (نص صورة الجنب) */
function narrowHouse(b: Batch, w: number, floors: number): void {
  for (let f = -1; f < floors; f++) {
    const [y0, y1] = f < 0 ? [0, GROUND_H] : [GROUND_H + f * FLOOR_H, GROUND_H + (f + 1) * FLOOR_H]
    const [v0, v1] = f < 0 ? [0, 0.28] : [0.28 + (f % 3) * 0.24, 0.28 + ((f % 3) + 1) * 0.24]
    b.quad('side', [V(-w / 2, y0, 0), V(w / 2, y0, 0), V(w / 2, y1, 0), V(-w / 2, y1, 0)], [0.5, v0, 1, v0, 1, v1, 0.5, v1])
    b.box(STONE, w + 0.05, 0.12, 0.22, 0, y1, 0.05)
  }
  const H = GROUND_H + floors * FLOOR_H
  b.box(STONE, w + 0.2, 0.3, 0.7, 0, H + 0.15, 0)
  b.box(STONE, w, 0.6, 0.3, 0, H + 0.6, -0.1)
  // باب خشب مقوّس
  b.box(0x5b351d, 1.3, 2.3, 0.12, 0, 1.15, 0.03)
  b.add(new THREE.CylinderGeometry(0.65, 0.65, 0.12, 14), 0x5b351d, move(0, 2.3, 0.03, 1, 1, 1, 0, Math.PI / 2))
  b.box(STONE, 0.24, 2.4, 0.26, -0.8, 1.2, 0.08)
  b.box(STONE, 0.24, 2.4, 0.26, 0.8, 1.2, 0.08)
  b.add(new THREE.TorusGeometry(0.8, 0.13, 6, 12, Math.PI), STONE, move(0, 2.35, 0.1))
}

/** برج الناصية المدوّر بالقبة الخضرا */
function cornerTower(b: Batch, r: number, floors: number): void {
  // صورة building-a ملفوفة على أسطوانة: 3 شبابيك على تلت ونص اللفة
  const arc = TW * PX * 1.02
  const bend = (px: number, z: number): [number, number] => {
    const a = ((px - TW / 2) / TW) * (arc / r)
    return [Math.sin(a) * (r + z), Math.cos(a) * (r + z)]
  }
  const turn = arc / r
  const keep = b.at.clone()
  for (const k of [-0.5, 0.5]) {
    b.at = keep.clone().multiply(new THREE.Matrix4().makeRotationY(k * turn))
    // الناحية اللي باينة بس (حوالي 240 درجة)، واللي ورا حيطة سادة
    const part = { bend, steps: low ? 5 : 9, ...(k < 0 ? { from: 384 } : { to: 640 }) }
    slice(b, 'a', SHOP_A, 1106, 1536, 0, part)
    for (let f = 0; f < floors; f++) slice(b, 'a', WINDOW_A, 737 + ROWS[2 - (f % 3)], 1106 + ROWS[2 - (f % 3)], GROUND_H + f * FLOOR_H, { shift: ROWS[2 - (f % 3)], ...part })
  }
  b.at = keep
  shopSpill(b, 7, 0.4, 5.4)
  const H = GROUND_H + floors * FLOOR_H
  b.add(new THREE.CylinderGeometry(r - 0.45, r - 0.45, H, 12, 1, true), STONE, move(0, H / 2, 0))
  const seg = low ? 12 : 24
  const ring = (rr: number, h: number, y: number, color = STONE): void => b.add(new THREE.CylinderGeometry(rr, rr, h, seg), color, move(0, y, 0))
  for (let f = 0; f < floors; f++) ring(r + 0.16, 0.14, GROUND_H + f * FLOOR_H)
  ring(r + 0.25, 0.2, H + 0.1)
  ring(r + 0.5, 0.18, H + 0.28)
  ring(r + 0.02, 0.7, H + 0.7)
  ring(r + 0.16, 0.12, H + 1.1)
  // بلكونة ملفوفة بدرابزين حديد حوالين البرج
  for (const f of [1, 2]) {
    if (f >= floors) continue
    const y = GROUND_H + f * FLOOR_H + 0.14
    ring(r + 0.85, 0.16, y)
    const [R, N, h] = [r + 0.8, seg, 0.92]
    for (let i = 0; i < N; i++) {
      const [p, q] = [(i / N) * Math.PI * 2, ((i + 1) / N) * Math.PI * 2]
      const P = (a: number, yy: number): THREE.Vector3 => V(Math.sin(a) * R, yy, Math.cos(a) * R)
      const u = (R * Math.PI * 2) / N / 1.84
      b.quad('iron', [P(p, y + 0.08), P(q, y + 0.08), P(q, y + 0.08 + h), P(p, y + 0.08 + h)], [i * u, 0, (i + 1) * u, 0, (i + 1) * u, 1, i * u, 1], 1.15)
    }
    b.add(new THREE.TorusGeometry(R, 0.045, 4, seg), IRON, move(0, y + 0.08 + h, 0, 1, 1, 1, 0, Math.PI / 2))
  }
  // القبة: رقبة بشبابيك، ونص كرة بضلوع، ومسلة دهبي
  ring(r * 0.8, 0.9, H + 1.6)
  for (let i = 0; i < 10; i++) {
    if (low) break
    const a = (i / 10) * Math.PI * 2
    b.box(0x35525a, 0.42, 0.55, 0.06, Math.sin(a) * r * 0.8, H + 1.62, Math.cos(a) * r * 0.8, a)
  }
  ring(r * 0.88, 0.14, H + 2.1)
  const dome = new THREE.SphereGeometry(r * 0.82, seg, low ? 5 : 9, 0, Math.PI * 2, 0, Math.PI / 2)
  b.add(dome, 0x5f9c86, move(0, H + 2.15, 0, 1, 1.05, 1))
  if (!low) for (let i = 0; i < 12; i++)
    b.add(new THREE.TorusGeometry(r * 0.83, 0.05, 4, 10, Math.PI / 2), 0x467c69, move(0, H + 2.15, 0, 1, 1.05, 1, (i / 12) * Math.PI * 2))
  b.add(new THREE.SphereGeometry(0.2, 10, 8), 0xd9a441, move(0, H + 2.3 + r * 0.88, 0))
  b.add(new THREE.ConeGeometry(0.09, 0.9, 8), 0xd9a441, move(0, H + 2.85 + r * 0.88, 0))
}

// ---------- قطع الرصيف ----------
const groundShadow = (b: Batch, x: number, z: number, rx: number, rz: number): void => {
  for (const k of low ? [1] : [1, 0.72, 0.45]) b.add(DISC, 0xffffff, move(x, 0.012 + (1 - k) * 0.01, z, rx * k, 1, rz * k), { key: 'shadow', flat: 1 })
}
const DISC = new THREE.CircleGeometry(1, 18).rotateX(-Math.PI / 2)
const CYL = new THREE.CylinderGeometry(1, 1, 1, 10)

const LAMP_POST = new THREE.LatheGeometry(
  [[0.3, 0], [0.3, 0.12], [0.2, 0.2], [0.22, 0.7], [0.13, 0.85], [0.085, 1.2], [0.07, 3.3], [0.14, 3.4], [0.06, 3.5], [0.16, 3.62]].map(([x, y]) => new THREE.Vector2(x, y)),
  9,
)
function lamp(b: Batch, x: number, z: number): void {
  groundShadow(b, x, z, 0.55, 0.55)
  b.add(LAMP_POST, 0x2b2a29, move(x, 0, z))
  b.add(new THREE.CylinderGeometry(0.27, 0.16, 0.55, 6), 0xffe2a0, move(x, 3.9, z), { flat: BULB })
  if (!low) for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    b.box(0x2b2a29, 0.035, 0.58, 0.035, x + Math.sin(a) * 0.225, 3.9, z + Math.cos(a) * 0.225)
  }
  b.add(new THREE.ConeGeometry(0.36, 0.34, 6), 0x2b2a29, move(x, 4.33, z))
  b.add(new THREE.SphereGeometry(0.06, 6, 5), 0x2b2a29, move(x, 4.55, z))
}

function tree(b: Batch, x: number, z: number, s: number, seed: number): void {
  groundShadow(b, x, z, 1.5 * s, 1.5 * s)
  b.add(new THREE.CylinderGeometry(0.13, 0.22, 2.3, 7), 0x6f4a2d, move(x, 1.15 * s, z, s))
  const r = (i: number): number => Math.abs(Math.sin((seed + i) * 12.9898) * 43758.5453) % 1
  const greens = [0x7cc043, 0x64ab38, 0x90cc50]
  // طبقتين ورق وقمة، بأحجام مختلفة
  for (let i = 0; i < 11; i++) {
    if (low && i > 5 && i < 10) continue
    const [ring, y, size] = i < 6 ? [0.98, 2.75, 0.78] : i < 10 ? [0.62, 3.5, 0.74] : [0, 4.05, 0.7]
    const a = i * (i < 6 ? 1.047 : 1.571) + seed
    blob(b, greens[(i * 2 + seed) % 3], x + Math.cos(a) * ring * s, (y + r(i) * 0.35) * s, z + Math.sin(a) * ring * s, (size + r(i + 9) * 0.22) * s, a, true)
  }
}

function palm(b: Batch, x: number, z: number, h: number, seed: number): void {
  groundShadow(b, x, z, 1.1, 1.1)
  const lean = Math.sin(seed) * 0.5
  const N = 9
  for (let i = 0; i < N; i++) {
    const t = i / N
    b.add(new THREE.CylinderGeometry(0.2 - t * 0.05, 0.25 - t * 0.05, h / N, 7), i % 2 ? 0x8a6540 : 0x7a5836, move(x + lean * t * t, h * (t + 0.5 / N), z))
  }
  const top = V(x + lean, h, z)
  for (let i = 0; i < 13; i++) {
    const a = (i / 13) * Math.PI * 2 + seed
    const up = 0.75 + 0.55 * (i % 2)
    const L = 2.5
    let prev: THREE.Vector3[] | null = null
    for (let k = 0; k <= 5; k++) {
      const t = k / 5
      const d = L * t
      const y = up * Math.sin(t * 2.2) - 1.9 * t * t * t
      const w = 0.42 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.88)) + 0.02
      const c = top.clone().add(V(Math.cos(a) * d, y, Math.sin(a) * d))
      const side = V(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(w)
      const row = [c.clone().add(side).add(V(0, -w * 0.45, 0)), c, c.clone().sub(side).add(V(0, -w * 0.45, 0))]
      if (prev) {
        const z8 = [0, 0, 0, 0, 0, 0, 0, 0]
        b.quad('plain', [prev[0], row[0], row[1], prev[1]], z8, 0.92 - t * 0.12, 0x5f9a3c)
        b.quad('plain', [prev[1], row[1], row[2], prev[2]], z8, 1.08 - t * 0.1, 0x5f9a3c)
      }
      prev = row
    }
  }
}

function cafeSet(b: Batch, x: number, z: number, turn: number): void {
  groundShadow(b, x, z, 1.15, 0.95)
  b.add(CYL, 0xf4eee4, move(x, 0.82, z, 0.44, 0.06, 0.44))
  b.add(CYL, IRON, move(x, 0.42, z, 0.045, 0.76, 0.045))
  b.add(CYL, IRON, move(x, 0.04, z, 0.24, 0.06, 0.24))
  b.add(CYL, 0xc78a3a, move(x, 0.92, z, 0.07, 0.14, 0.07))
  if (low) return
  for (const s of [0, 1]) {
    const a = turn + s * Math.PI
    const [cx, cz] = [x + Math.cos(a) * 0.78, z + Math.sin(a) * 0.78]
    b.add(CYL, 0x9a5a2b, move(cx, 0.5, cz, 0.25, 0.06, 0.25))
    for (const [lx, lz] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) b.box(0x6d3b1a, 0.045, 0.5, 0.045, cx + lx, 0.25, cz + lz)
    b.add(new THREE.TorusGeometry(0.23, 0.032, 5, 10, Math.PI), 0x6d3b1a, move(cx + Math.cos(a) * 0.22, 0.82, cz + Math.sin(a) * 0.22, 1, 1.15, 1, Math.PI / 2 - a))
    for (const k of [-0.23, 0.23]) b.box(0x6d3b1a, 0.05, 0.34, 0.05, cx + Math.cos(a) * 0.22 - Math.sin(a) * k, 0.67, cz + Math.sin(a) * 0.22 + Math.cos(a) * k)
  }
}

/** كشك الجرايد. الوش ناحية +z، ونفس الصورة على الجنبين */
function kiosk(b: Batch): void {
  const [w, h] = [1.5, 2.25]
  groundShadow(b, 0, 0, 1.25, 1.25)
  const keep = b.at.clone()
  for (const [i, s] of [1, 0.9, 0.7, 0.9].entries()) {
    b.at = keep.clone().multiply(new THREE.Matrix4().makeRotationY((i * Math.PI) / 2))
    b.quad('kiosk', [V(-w / 2, 0.05, w / 2), V(w / 2, 0.05, w / 2), V(w / 2, h, w / 2), V(-w / 2, h, w / 2)], [0, 0, 1, 0, 1, 1, 0, 1], s)
    b.box(0x1f4a31, 0.12, h, 0.12, w / 2, h / 2, w / 2)
  }
  b.at = keep
  b.box(0x1f4a31, w + 0.2, 0.14, w + 0.2, 0, 0.07, 0)
  b.box(0x27573b, w + 0.3, 0.16, w + 0.3, 0, h + 0.08, 0)
  b.box(0x1f4a31, w + 0.55, 0.08, w + 0.55, 0, h + 0.2, 0)
  b.add(new THREE.CylinderGeometry(0.22, 1.36, 0.75, 4, 1).toNonIndexed(), 0x2f6b49, move(0, h + 0.6, 0, 1, 1, 1, Math.PI / 4))
  b.add(new THREE.SphereGeometry(0.17, 8, 6), 0x1f4a31, move(0, h + 1.05, 0))
  b.add(new THREE.ConeGeometry(0.05, 0.4, 6), 0xd9a441, move(0, h + 1.32, 0))
}

function fountain(b: Batch, x: number, z: number): void {
  const stone = 0xe9d8bd
  const lathe = (pts: number[][], color: number): void => b.add(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 18), color, move(x, 0, z))
  groundShadow(b, x, z, 2.5, 2.5)
  lathe([[2.05, 0], [2.05, 0.2], [1.9, 0.28], [1.95, 0.6], [2.1, 0.7], [1.75, 0.72], [1.7, 0.4]], stone)
  b.add(DISC, 0x8fd3e6, move(x, 0.52, z, 1.75), { flat: 1.05 })
  lathe([[0.45, 0.4], [0.28, 0.8], [0.24, 1.3], [1.1, 1.62], [1.15, 1.74], [0.95, 1.7]], stone)
  b.add(DISC, 0xa9e0ee, move(x, 1.69, z, 0.98), { flat: 1.08 })
  lathe([[0.22, 1.6], [0.16, 2.2], [0.6, 2.42], [0.64, 2.52], [0.5, 2.5]], stone)
  b.add(DISC, 0xc3ecf5, move(x, 2.49, z, 0.52), { flat: 1.1 })
  b.add(new THREE.ConeGeometry(0.16, 0.9, 8), 0xeafaff, move(x, 2.9, z), { flat: 1.08 })
  // خيوط المية النازلة
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    b.box(0xdaf4fb, 0.05, 1.12, 0.05, x + Math.cos(a) * 1.14, 1.14, z + Math.sin(a) * 1.14)
    if (i % 2) b.box(0xdaf4fb, 0.04, 0.8, 0.04, x + Math.cos(a) * 0.64, 2.1, z + Math.sin(a) * 0.64)
  }
}

/** عربية من التلاتينات، جنبها ناحية الكاميرا (+z) ووشها ناحية +x */
function car(b: Batch, x: number, z: number, flip = 1): void {
  const keep = b.at.clone()
  b.at = keep.clone().multiply(move(x, 0, z, flip, 1, flip))
  groundShadow(b, 0, 0, 2.5, 1.2)
  const extrude = (pts: number[][], w: number, color: number, bevel = 0.1): void => {
    const s = new THREE.Shape(pts.map(([px, py]) => new THREE.Vector2(px, py)))
    const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 4 })
    b.add(g, color, move(0, 0, -w / 2))
  }
  const [body, dark] = [0x26304a, 0x1a1f2e]
  extrude([[-2, 0.55], [2.0, 0.55], [2.02, 1.12], [0.75, 1.22], [-1.75, 1.2], [-2.05, 0.95]], 1.15, body)
  extrude([[-1.55, 1.2], [0.72, 1.2], [0.42, 1.78], [0.2, 1.86], [-1.15, 1.86], [-1.45, 1.7]], 1.05, body, 0.08)
  for (const s of [-1, 1]) {
    const zz = s * 0.62
    b.box(0xbcd8e2, 0.72, 0.4, 0.03, -0.12, 1.52, zz)
    b.box(0xbcd8e2, 0.72, 0.4, 0.03, -0.95, 1.52, zz)
    b.box(dark, 2.3, 0.08, 0.34, 0, 0.42, s * 0.78)
    for (const wx of [-1.32, 1.35]) {
      b.add(new THREE.TorusGeometry(0.5, 0.13, 6, 12, Math.PI), dark, move(wx, 0.42, s * 0.72, 1, 1, 1.5))
      b.add(new THREE.CylinderGeometry(0.4, 0.4, 0.2, 16), 0x161616, move(wx, 0.4, s * 0.72, 1, 1, 1, 0, Math.PI / 2))
      b.add(new THREE.CylinderGeometry(0.24, 0.24, 0.23, 14), 0xe9e2d2, move(wx, 0.4, s * 0.72, 1, 1, 1, 0, Math.PI / 2))
    }
    b.add(new THREE.SphereGeometry(0.15, 8, 6), 0xfff0c0, move(2.02, 1.02, s * 0.5))
  }
  b.box(0xc9cdd2, 0.08, 0.5, 0.6, 2.12, 0.86, 0)
  b.box(0xc9cdd2, 0.09, 0.1, 1.6, 2.3, 0.5, 0)
  b.at = keep
}

function planter(b: Batch, x: number, z: number): void {
  b.add(new THREE.CylinderGeometry(0.34, 0.24, 0.5, 9), 0xb98a4a, move(x, 0.25, z))
  blob(b, 0x5c9c33, x, 0.72, z, 0.42, x)
  blob(b, 0x6fae3a, x + 0.12, 0.98, z - 0.05, 0.28, z)
}

function flag(b: Batch, x: number, z: number, h: number): void {
  b.add(CYL, 0xc99a4e, move(x, h / 2, z, 0.06, h, 0.06))
  b.add(new THREE.SphereGeometry(0.13, 8, 6), 0xe0ae4d, move(x, h, z))
  const N = 6
  for (let i = 0; i < N; i++) {
    const [p, q] = [i / N, (i + 1) / N]
    const wave = (t: number): number => Math.sin(t * 5.5) * 0.16 * t
    const drop = (t: number): number => -0.22 * t
    const [X, W, H] = [x + 0.06, 2.4, 1.6]
    b.quad(
      'flag',
      [V(X + p * W, h - 0.2 - H + drop(p), z + wave(p)), V(X + q * W, h - 0.2 - H + drop(q), z + wave(q)), V(X + q * W, h - 0.2 + drop(q), z + wave(q)), V(X + p * W, h - 0.2 + drop(p), z + wave(p))],
      [p, 0, q, 0, q, 1, p, 1],
      [p, q, q, p].map((t) => 1 - 0.14 * Math.cos(t * 5.5)),
    )
  }
}

// ---------- تركيب الحتت ----------
// كل حتة طولها 28، بتبدأ عند z=0 وبتمشي لـ -28. side: -1 شمال، 1 يمين
const FRONT = 6.5
const WALK_Y = 0.225

function buildBlock(variant: number, side: number): THREE.Group {
  const b = new Batch()
  // مكان على جنب الشارع: x = بعده عن نص الطريق، z = مكانه في الحتة. الوش ناحية الطريق
  const face = (x: number, z: number): void => {
    b.at = move(side * x, WALK_Y, z, 1, 1, 1, side < 0 ? Math.PI / 2 : -Math.PI / 2)
  }
  const world = (): void => {
    b.at = move(0, WALK_Y, 0)
  }
  const X = (x: number): number => side * x
  const sideStreet = (z0: number, w: number): void => {
    world()
    const [zc, y] = [z0 - w / 2, 0.02]
    const [near, far] = [3.45, 26]
    const [l, r] = side < 0 ? [-far, -near] : [near, far]
    const rw = w - 1.6
    b.quad('road', [V(l, y, zc + rw / 2), V(r, y, zc + rw / 2), V(r, y, zc - rw / 2), V(l, y, zc - rw / 2)], [l / 4.2, 0, r / 4.2, 0, r / 4.2, rw / 4.2, l / 4.2, rw / 4.2], 0.94)
    for (const s of [-1, 1]) b.box(0xcfcac0, far - near, 0.1, 0.2, (l + r) / 2, 0.03, zc + (s * rw) / 2)
    // عمارة في آخر الشارع الجانبي، تدي العمق
    face(24, zc)
    building(b, z0 % 2 ? 'a' : 'b', { floors: 3 })
  }

  if (variant === 0) {
    // قهوة ← شارع جانبي بعربية ← برج الناصية ← عمارة راجعة لورا قدامها شجر
    face(FRONT, -4)
    building(b, 'a', { floors: 3, awningColor: 0x2f6b45, balconies: [[0, 'all'], [1, 1], [2, 0], [2, 2]] })
    sideStreet(-8, 7)
    world()
    car(b, X(9.6), -11.6, -side)
    tree(b, X(14), -9, 1, 2)
    face(FRONT + 2.35, -17.6)
    cornerTower(b, 2.45, 3)
    face(FRONT + 1.7, -24)
    building(b, 'b', { floors: 3, balconies: [[1, 'all'], [2, 1]] })
    world()
    for (const z of [-1.7, -4, -6.3]) cafeSet(b, X(5.35), z, z)
    planter(b, X(5.9), -0.4)
    planter(b, X(5.9), -7.7)
    lamp(b, X(4.1), -7.4)
    lamp(b, X(4.1), -21.5)
    tree(b, X(6), -22.4, 0.92, 1)
    tree(b, X(6), -26.2, 0.86, 4)
  } else if (variant === 1) {
    // محل الطرابيش وكشك ← ميدان بنافورة وعلم ← بيت ضيق ← عمارة عالية
    face(FRONT, -4)
    building(b, 'b', { floors: 3, awningColor: 0x8c2434, balconies: [[0, 0], [0, 2], [1, 'all'], [2, 1]] })
    face(15.5, -12)
    building(b, 'a', { floors: 3, balconies: [[1, 'all']] })
    world()
    fountain(b, X(8.6), -12)
    flag(b, X(6.2), -9, 9.5)
    tree(b, X(12.3), -9.2, 1.05, 3)
    tree(b, X(12.3), -14.8, 1, 6)
    planter(b, X(6), -14.9)
    planter(b, X(11), -12)
    face(FRONT + 0.5, -18)
    narrowHouse(b, 4, 2)
    face(FRONT + 1.2, -24)
    building(b, 'a', { floors: 4, balconies: [[0, 1], [2, 'all'], [3, 1]] })
    face(5.4, -6.6)
    kiosk(b)
    world()
    lamp(b, X(4.1), -1.2)
    lamp(b, X(4.1), -15.4)
    palm(b, X(5.7), -21.2, 6.4, 2)
    palm(b, X(5.8), -26.6, 5.6, 5)
  } else {
    // عمارة عالية ← عمارة راجعة ← شارع بنخل ← برج ناصية
    face(FRONT + 0.2, -4)
    building(b, 'a', { floors: 4, awningColor: 0xb5762c, balconies: [[1, 'all'], [2, 1], [3, 'all']] })
    face(FRONT + 1.9, -12)
    building(b, 'b', { floors: 2, balconies: [[0, 'all'], [1, 1]] })
    sideStreet(-16, 7)
    world()
    palm(b, X(8.2), -17, 6.8, 1)
    palm(b, X(13.5), -22.2, 6, 3)
    face(FRONT + 2.35, -25.5)
    cornerTower(b, 2.45, 3)
    world()
    for (const z of [-10.2, -13.2]) cafeSet(b, X(6.2), z, z + 1)
    tree(b, X(6.1), -8.6, 0.8, 8)
    planter(b, X(5.7), -1)
    planter(b, X(5.7), -7)
    lamp(b, X(4.1), -8)
    lamp(b, X(4.1), -22.4)
    face(5.4, -15)
    kiosk(b)
  }
  return b.build()
}

/**
 * قصر عابدين في آخر الشارع، على شكل واجهته الحقيقية: مبنى طويل من دورين، الأرضي حجر بخطوط أفقية، والعلوي شبابيك
 * بشيش أخضر بينها أعمدة ملزوقة وتحتها درابزين، وسور فوق الكرنيش، وفي النص مدخل أعلى بقوس كبير وفوقه علم المملكة.
 * (الأسطح لحد دلوقتي ألوان سادة، وصور شات بتيجي في أمر القصر)
 */
function buildPalace(): THREE.Mesh {
  const b = new Batch()
  const [stone, light, line, green, granite, dark] = [0xd9bf92, 0xfff0d0, 0x957648, 0x2f6b55, 0x743c2c, 0x33200f]
  const curtain = 0xe9cf9a
  const [G, U] = [4.6, 5.1] // ارتفاع الدورين
  const TOP = G + U
  /** شباك مقفول بالشيش، أو مفتوح وراه ستارة (بتنوّر بالليل) */
  const pane = (x: number, y: number, w: number, h: number, z: number, open: boolean): void => {
    b.box(light, w + 0.34, h + 0.34, 0.16, x, y, z)
    if (open) b.add(BOX, curtain, move(x, y, z + 0.06, w, h, 0.14), { flat: BULB * 0.95 })
    else b.box(green, w, h, 0.14, x, y, z + 0.06)
    b.box(open ? green : 0x2d5f4c, 0.07, h, 0.18, x, y, z + 0.07)
  }
  /** جناح من x0 لـ x1 مقسوم لشبابيك، ووشه عند z */
  const wing = (x0: number, x1: number, bays: number, z: number, extra = 0): void => {
    const [w, xc] = [x1 - x0, (x0 + x1) / 2]
    const H = TOP + extra
    b.box(stone, w, H, 5, xc, H / 2, z - 2.5)
    b.box(line, w + 0.2, 0.7, 5.2, xc, 0.35, z - 2.5)
    for (let k = 1; k < 7; k++) b.box(line, w, 0.09, 0.06, xc, 0.7 + k * 0.52, z)
    b.box(light, w + 0.3, 0.34, 5.4, xc, G, z - 2.5)
    b.box(light, w + 0.5, 0.42, 5.8, xc, H - 0.1, z - 2.5)
    b.box(line, w + 0.2, 0.14, 5.4, xc, H - 0.42, z - 2.5)
    b.box(light, w + 1, 0.26, 6.6, xc, H + 0.24, z - 2.5)
    // السور اللي فوق
    b.box(stone, w, 0.8, 0.4, xc, H + 0.76, z - 0.2)
    b.box(light, w + 0.2, 0.18, 0.6, xc, H + 1.22, z - 0.2)
    const bw = w / bays
    for (let i = 0; i <= bays; i++) {
      const x = x0 + i * bw
      b.box(light, 0.6, 1.15, 0.62, x, H + 0.86, z - 0.18)
      b.add(new THREE.CylinderGeometry(0.25, 0.29, U - 1.3, 8), light, move(x, G + 0.5 + (U - 1.3) / 2, z + 0.14))
      b.box(light, 0.74, 0.3, 0.5, x, H - 0.66, z + 0.12)
      b.box(light, 0.72, 0.36, 0.5, x, G + 0.36, z + 0.12)
    }
    for (let i = 0; i < bays; i++) {
      const x = x0 + (i + 0.5) * bw
      const n = Math.round(Math.abs(x) * 1.7) + i
      pane(x, 2.35, 1.15, 1.75, z, n % 4 === 1)
      pane(x, G + 2.35, 1.2, 2.75, z, n % 5 < 2)
      b.box(light, 1.9, 0.2, 0.34, x, G + 4.0, z + 0.1)
      // درابزين تحت الشباك
      b.box(light, bw - 0.7, 0.14, 0.36, x, G + 0.86, z + 0.16)
      for (let k = -2; k <= 2; k++) b.box(light, 0.13, 0.56, 0.2, x + k * ((bw - 1.1) / 4), G + 0.52, z + 0.14)
    }
  }
  for (const s of [-1, 1]) {
    const span = (a: number, c: number): [number, number] => (s < 0 ? [-c, -a] : [a, c])
    wing(...span(4.9, 25.9), 7, 0)
    wing(...span(25.9, 33.9), 2, 1.1, 0.5)
  }

  // المدخل في النص: أعلى وطالع لقدام
  const [W, H, z] = [9.8, 12.6, 1.5]
  b.box(stone, W, H, 6.5, 0, H / 2, z - 3.25)
  b.box(granite, W + 0.24, 1.1, 6.7, 0, 0.55, z - 3.25)
  for (let k = 1; k < 7; k++) b.box(line, W, 0.09, 0.06, 0, 1.0 + k * 0.52, z)
  b.box(light, W + 0.3, 0.3, 6.8, 0, G, z - 3.25)
  for (const x of [-4.45, 4.45]) b.box(light, 0.9, H - 1.1, 0.3, x, 1.1 + (H - 1.1) / 2, z + 0.06)
  for (const [w, h, y] of [[0.4, 0.4, -0.35], [1.1, 0.34, 0.02], [1.7, 0.24, 0.3]]) b.box(light, W + w, h, 6.5 + w, 0, H + y, z - 3.25)
  b.box(stone, W, 0.9, 0.5, 0, H + 0.84, z - 0.2)
  b.box(light, W + 0.3, 0.2, 0.7, 0, H + 1.36, z - 0.2)
  b.box(stone, 3.6, 1.5, 0.7, 0, H + 1.5, z - 0.1)
  b.box(light, 4, 0.24, 0.9, 0, H + 2.3, z - 0.1)
  b.add(new THREE.CylinderGeometry(0.62, 0.62, 0.2, 14), 0xd9a441, move(0, H + 1.5, z + 0.32, 1, 1, 1, 0, Math.PI / 2))
  // الشباك المقوّس الكبير: برواز، وإزاز بينوّر بالليل، وأضلاع
  const arc = (r: number, d: number, y: number, zz: number, color: number, flat?: number): void => {
    const sh = new THREE.Shape([new THREE.Vector2(-r, 0), new THREE.Vector2(r, 0)])
    sh.absarc(0, 0, r, 0, Math.PI, false)
    b.add(new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false, curveSegments: 14 }), color, move(0, y, zz), flat ? { flat } : {})
  }
  const ay = G + 3.6
  arc(2.35, 0.3, ay, z, light)
  b.box(light, 4.7, 1.5, 0.3, 0, ay - 0.72, z + 0.15)
  arc(1.85, 0.12, ay, z + 0.3, curtain, BULB * 0.95)
  b.add(BOX, curtain, move(0, ay - 0.6, z + 0.36, 3.7, 1.2, 0.12), { flat: BULB * 0.95 })
  for (const a of [0.6, 1.1, Math.PI / 2, 2.04, 2.54]) b.add(BOX, green, move(Math.cos(a) * 0.92, ay + Math.sin(a) * 0.92, z + 0.44, 1.85, 0.09, 0.08, 0, 0, a))
  for (const x of [-0.95, 0.95]) b.box(green, 0.1, 1.2, 0.1, x, ay - 0.6, z + 0.45)
  b.box(green, 3.8, 0.12, 0.12, 0, ay, z + 0.45)
  b.box(light, 0.6, 1.1, 0.5, 0, ay + 2.35, z + 0.22)
  // عمودين كل ناحية جنب القوس
  for (const x of [-3.5, 3.5]) {
    pane(x, G + 2.7, 0.85, 2.6, z, false)
    b.box(light, 1.5, 0.22, 0.4, x, G + 4.4, z + 0.1)
  }
  // الباب: عمودين وفرنتون مثلث، وقوس غامق
  for (const x of [-1.75, 1.75]) {
    b.box(granite, 0.8, 1.2, 1.1, x, 0.6, z + 0.5)
    b.add(new THREE.CylinderGeometry(0.3, 0.34, 2.9, 10), light, move(x, 2.65, z + 0.5))
    b.box(light, 0.86, 0.26, 1, x, 4.2, z + 0.45)
  }
  b.box(light, 4.8, 0.4, 1.3, 0, 4.5, z + 0.5)
  const tri = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-2.6, 0), new THREE.Vector2(2.6, 0), new THREE.Vector2(0, 1.25)]), { depth: 1.2, bevelEnabled: false })
  b.add(tri, light, move(0, 4.7, z))
  b.box(dark, 2.3, 2.6, 0.2, 0, 1.3, z + 0.02)
  arc(1.15, 0.12, 2.6, z, dark)
  for (const x of [-2.75, 2.75]) {
    b.box(0x2b2a29, 0.12, 0.7, 0.12, x, 2.5, z + 0.5)
    b.add(new THREE.SphereGeometry(0.34, 8, 6), 0xffe2a0, move(x, 3.1, z + 0.5), { flat: BULB })
  }
  // علم المملكة: أخضر وعليه الهلال
  const fy = H + 2.4
  b.add(CYL, 0xd8c49a, move(0, fy + 2.5, z - 0.6, 0.1, 5, 0.1))
  for (let i = 0; i < 6; i++) {
    const [p, q] = [i / 6, (i + 1) / 6]
    const [Y, wave] = [fy + 4.9, (t: number): number => Math.sin(t * 5.5) * 0.35 * t]
    b.quad('plain', [V(0.1 + p * 4, Y - 2.6 - p * 0.3, z - 0.6 + wave(p)), V(0.1 + q * 4, Y - 2.6 - q * 0.3, z - 0.6 + wave(q)), V(0.1 + q * 4, Y - q * 0.3, z - 0.6 + wave(q)), V(0.1 + p * 4, Y - p * 0.3, z - 0.6 + wave(p))], ZERO, 1 - 0.12 * Math.cos(q * 5.5), 0x0c6b3a)
  }
  b.add(new THREE.TorusGeometry(0.62, 0.17, 5, 14, Math.PI * 1.45), 0xffffff, move(1.75, fy + 3.45, z - 0.2, 1, 1, 0.4, 0, 0, Math.PI * 0.28), { flat: 1 })

  const mesh = b.build().children[0] as THREE.Mesh
  mesh.material = bulbMaterial(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, fog: false }))
  return mesh
}

// القصر بالليل متسلّط عليه نور دافي، فيبان من آخر الشارع
const FLOOD = new THREE.Color(0xffd9a0)

export interface Downtown {
  /** الحتت المتحركة (كل واحدة بتلف لآخر الشارع لما تعدّي الكاميرا) */
  blocks: THREE.Group[]
  palace: THREE.Mesh
  /** أماكن لمبات عواميد النور جوه كل حتة، عشان هالة الليل */
  lampSpots: THREE.Vector3[][]
  /** night: من 0 (نهار) لـ 1 (ليل)، بيولّع الشبابيك والمحلات */
  setTint(tint: THREE.Color, fog: THREE.Color, night: number): void
}

const LAMPS: number[][] = [[-7.4, -21.5], [-1.2, -15.4], [-8, -22.4]]

// المفصّل للحتت اللي قدام الكاميرا لحد المسافة دي، والباقي (بعيد أو ورا الكاميرا) النسخة الخفيفة
const NEAR_Z = -32
const BEHIND_Z = 9
export function pickDetail(block: THREE.Object3D): void {
  const z = block.position.z
  const isNear = z > NEAR_Z && z - BLOCK_LENGTH < BEHIND_Z
  block.children[0].visible = isNear
  block.children[1].visible = !isNear
}

export function buildDowntown(): Downtown {
  const make = (isLow: boolean): THREE.Group[][] => {
    low = isLow
    const r = [-1, 1].map((side) => Array.from({ length: VARIANTS }, (_, v) => buildBlock(v, side)))
    low = false
    return r
  }
  const [near, far] = [make(false), make(true)]
  const blocks: THREE.Group[] = []
  const lampSpots: THREE.Vector3[][] = []
  for (let i = 0; i < BLOCK_COUNT; i++) {
    const g = new THREE.Group()
    const details = [new THREE.Group(), new THREE.Group()]
    g.add(...details)
    const spots: THREE.Vector3[] = []
    for (const s of [0, 1]) {
      // الجنبين مش بنفس الترتيب عشان الشارع ما يبانش مرايا
      const v = (i + s) % VARIANTS
      details[0].add(near[s][v].clone())
      details[1].add(far[s][v].clone())
      for (const z of LAMPS[v]) spots.push(V((s ? 1 : -1) * 4.1, WALK_Y + 3.9, z))
    }
    g.position.z = BLOCK_START_Z - i * BLOCK_LENGTH
    pickDetail(g)
    blocks.push(g)
    lampSpots.push(spots)
  }
  const palace = buildPalace()
  palace.position.set(0, 0, -178)
  palace.scale.setScalar(2.5)
  palace.matrixAutoUpdate = true
  return {
    blocks,
    palace,
    lampSpots,
    setTint(tint, fog, night) {
      const all = materials()
      for (const [k, m] of Object.entries(all)) if (k !== 'shadow' && k !== 'spill') m.color.copy(tint)
      nightLight.value = THREE.MathUtils.clamp((night - 0.12) / 0.5, 0, 1)
      all.spill.opacity = nightLight.value * 0.5
      all.spill.visible = nightLight.value > 0.01
      ;(palace.material as THREE.MeshBasicMaterial).color.copy(tint).lerp(fog, 0.1).lerp(FLOOD, 0.34 * night)
    },
  }
}

// ---------- البوابة بين العالمين ----------
// على التصميم المعتمد (design/units/unit-2/concept/gate-approved.png)، والأسطح صور شات من أمر 024 (design/units/unit-2/gate)
const GATE_DEPTH = 5
/** الحد الفاصل بين الشارعين: نص سُمك البوابة */
export const GATE_MIDDLE = GATE_DEPTH / 2

function signTexture(text: string): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 160
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  const draw = (): void => {
    const g = c.getContext('2d')
    if (!g) return
    g.fillStyle = '#0c1d4f'
    g.fillRect(0, 0, 1024, 160)
    g.fillStyle = '#f7d57e'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.direction = 'rtl'
    g.font = '700 122px "Aref Ruqaa", serif'
    g.fillText(text, 512, 84)
    t.needsUpdate = true
  }
  draw()
  void document.fonts?.load('700 122px "Aref Ruqaa"', text).then(draw, () => undefined)
  return t
}

// وش البرج: صورة 1024×1536 متقسمة لمناطق، وكل منطقة طالعة أو غايرة بحدودها الحقيقية (القوس قوس مش مستطيل)
interface Region {
  line: THREE.Vector2[]
  z: number
  inside?: Region[]
}
const rect = (x0: number, y0: number, x1: number, y1: number): THREE.Vector2[] =>
  [[x0, y1], [x1, y1], [x1, y0], [x0, y0]].map(([x, y]) => new THREE.Vector2(x, y))
/** فتحة بقوس مدبب: من x0 لـ x1، القمة عند top، والانحناء بيبدأ عند spring */
function pointed(x0: number, x1: number, top: number, spring: number, bottom: number): THREE.Vector2[] {
  const [w, h, c] = [(x1 - x0) / 2, spring - top, (x0 + x1) / 2]
  const r = (w * w + h * h) / (2 * w)
  const end = Math.asin(h / r)
  const p = [new THREE.Vector2(x0, bottom), new THREE.Vector2(x1, bottom)]
  const N = 7
  for (let i = 0; i <= N; i++) p.push(new THREE.Vector2(c + w - r + Math.cos((i / N) * end) * r, spring - Math.sin((i / N) * end) * r))
  for (let i = N - 1; i >= 0; i--) p.push(new THREE.Vector2(c - w + r - Math.cos((i / N) * end) * r, spring - Math.sin((i / N) * end) * r))
  return p
}
function facade(b: Batch, key: MatKey, x: number, y: number, z: number, width: number, regions: Region[]): void {
  const s = width / TW
  const world = (p: THREE.Vector2, dz: number): THREE.Vector3 => V(x + (p.x - TW / 2) * s, y + (TH - p.y) * s, z + dz)
  const draw = (r: Region, parent: number | null): void => {
    const inner = r.inside ?? []
    const shape = new THREE.Shape(r.line)
    shape.holes = inner.map((h) => new THREE.Path(h.line))
    const g = new THREE.ShapeGeometry(shape)
    const [pos, uv] = [g.getAttribute('position'), g.getAttribute('uv')]
    for (let i = 0; i < pos.count; i++) {
      const p = new THREE.Vector2(pos.getX(i), pos.getY(i))
      uv.setXY(i, p.x / TW, 1 - p.y / TH)
      const w = world(p, r.z)
      pos.setXYZ(i, w.x, w.y, w.z)
    }
    b.add(g, 0xffffff, new THREE.Matrix4(), { key, flat: parent !== null && r.z < parent ? 0.9 : 1.02 })
    if (parent !== null) {
      // الجوانب بين المنطقة واللي حواليها، ولونها من الناحية العالية
      const up = r.z > parent
      const c = r.line.reduce((a, p) => a.add(p), new THREE.Vector2()).divideScalar(r.line.length)
      r.line.forEach((p, i) => {
        const q = r.line[(i + 1) % r.line.length]
        const mid = p.clone().add(q).multiplyScalar(0.5)
        const e = c.clone().sub(mid).normalize().multiplyScalar(up ? 4 : -4)
        const uvs = [p, q, q, p].flatMap((t) => [(t.x + e.x) / TW, 1 - (t.y + e.y) / TH])
        // وش الجنب لفوق = منوّر، لتحت = ضلمة
        const len = p.distanceTo(q) || 1
        const lift = ((mid.y < c.y ? 1 : -1) * (up ? 1 : -1) * Math.abs(q.x - p.x)) / len
        b.quad(key, [world(p, parent), world(q, parent), world(q, r.z), world(p, r.z)], uvs, 0.74 + 0.3 * lift)
      })
    }
    for (const h of inner) draw(h, r.z)
  }
  draw({ line: rect(0, 0, TW, TH), z: 0, inside: regions }, null)
}
const TOWER_LOW: Region[] = [
  { line: rect(277, 78, 747, 690), z: 0.12, inside: [{ line: pointed(328, 690, 150, 420, 688), z: -0.6 }] },
  { line: rect(1, 728, 1023, 804), z: 0.2 },
  { line: rect(308, 892, 716, 1412), z: 0.14, inside: [{ line: rect(342, 927, 684, 1371), z: 0.02 }] },
]
const TOWER_UP: Region[] = [
  {
    line: rect(182, 147, 842, 689),
    z: 0.08,
    inside: [
      { line: pointed(246, 468, 218, 350, 660), z: 0.18, inside: [{ line: pointed(280, 436, 268, 372, 628), z: -0.3 }] },
      { line: pointed(554, 778, 218, 350, 660), z: 0.18, inside: [{ line: pointed(586, 742, 268, 372, 628), z: -0.3 }] },
    ],
  },
  { line: rect(1, 745, 1023, 783), z: 0.24 },
  { line: rect(1, 860, 1023, 876), z: 0.16 },
  { line: pointed(307, 717, 922, 1130, 1442), z: 0.16, inside: [{ line: pointed(348, 677, 965, 1150, 1408), z: -0.35 }] },
]

export function buildGate(): THREE.Group {
  const b = new Batch()
  const [stone, light, brick, gold, marble, wood] = [0xffffff, 0xffe2bd, 0xc25a44, 0xe0a93f, 0xf6f1ea, 0x5a2a17]
  // القوس المدبب: نص عرض الفتحة A، وبداية الانحناء SPRING، وارتفاع القمة RISE
  const [A, SPRING, RISE] = [4.35, 5.2, 4.7]
  const TILE = 4.5
  // قطعة حجر: صورة الحجر بمقاس ثابت، والإضاءة أفتح شوية لأن لونها جوه الصورة
  const rock = { key: 'gstone' as MatKey, tile: TILE, tone: (): number => 1.16 }
  const block = (w: number, h: number, d: number, x: number, y: number, z: number): void => b.add(BOX, stone, move(x, y, z, w, h, d), rock)
  const R = (A * A + RISE * RISE) / (2 * A)
  const end = Math.asin(RISE / R)
  /** نقطة على القوس: t من 0 (يمين) لـ 1 (شمال)، وout = المسافة لبره */
  const arch = (t: number, out: number): [number, number] => {
    const s = t <= 0.5 ? 1 : -1
    const a = (t <= 0.5 ? t * 2 : (1 - t) * 2) * end
    const r = R + out
    // عند القمة نمشي الاتنين على خط النص عشان ما يفتحش
    const x = A - R + Math.cos(a) * r
    return [s * Math.max(0, x), SPRING + Math.sin(a) * r]
  }
  const curve = (out: number, n = 32): THREE.Vector2[] => Array.from({ length: n + 1 }, (_, i) => new THREE.Vector2(...arch(i / n, out)))

  // جسم البوابة: لوح تخين مفرّغ منه القوس
  const TOP = 14.2
  const body = new THREE.Shape([new THREE.Vector2(-6, 0), new THREE.Vector2(-A, 0), ...curve(0).reverse(), new THREE.Vector2(A, 0), new THREE.Vector2(6, 0), new THREE.Vector2(6, TOP), new THREE.Vector2(-6, TOP)])
  b.add(new THREE.ExtrudeGeometry(body, { depth: GATE_DEPTH, bevelEnabled: false }), stone, move(0, 0, -GATE_DEPTH), rock)
  // صنجات القوس بلونين، طالعة لقدام
  const N = 25
  for (let i = 0; i < N; i++) {
    const [p, q] = [i / N, (i + 1) / N]
    const [a, c, d, e] = [arch(p, 0), arch(q, 0), arch(q, 1.15), arch(p, 1.15)]
    const col = i % 2 ? light : brick
    const z = 0.22
    b.quad('gstone', [V(a[0], a[1], z), V(e[0], e[1], z), V(d[0], d[1], z), V(c[0], c[1], z)], VOUSSOIR(i), 1.05, i % 2 ? 0xfff4e2 : 0xc0665a)
    b.quad('plain', [V(a[0], a[1], z), V(c[0], c[1], z), V(c[0], c[1], -0.5), V(a[0], a[1], -0.5)], ZERO, 0.62, col)
    b.quad('plain', [V(e[0], e[1], z), V(d[0], d[1], z), V(d[0], d[1], 0), V(e[0], e[1], 0)], ZERO, 0.8, col)
  }
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) b.add(BOX, i % 2 ? 0xc0665a : 0xfff4e2, move(s * (A + 0.58), SPRING - 0.35 - i * 0.7, 0, 1.15, 0.7, 0.44), rock)
  // المقرنصات: 4 صفوف حنيات متدلية، كل صف أوطى وأدخل من اللي قبله، ومتزحلق نص حنية
  for (let k = 0; k < 4; k++) {
    const CELLS = 22 - k * 2
    const SEG = CELLS * 2
    const [top, tip, z0, z1] = [-0.02 - k * 0.36, -0.8 - k * 0.36, -0.22 - k * 0.75, -0.8 - k * 0.75]
    // عند طرفي القوس الصفوف بتلم على الحيطة بدل ما تتقطع في الهوا
    const at = (i: number, out: number, z: number): THREE.Vector3 => {
      const t = 0.015 + (0.97 * i) / SEG
      return V(...arch(t, out * THREE.MathUtils.smoothstep(Math.min(t, 1 - t), -0.03, 0.2)), z)
    }
    for (let i = 0; i < SEG; i++) {
      const [u, w] = [(i / 2 + (k % 2) / 2) / 4, ((i + 1) / 2 + (k % 2) / 2) / 4]
      const l = 1.06 - k * 0.1
      b.quad('muq', [at(i, tip, z1), at(i + 1, tip, z1), at(i + 1, top, z0), at(i, top, z0)], [u, 0.03, w, 0.03, w, 0.99, u, 0.99], [l * 0.82, l * 0.82, l, l])
    }
  }
  // المثلثين الفيروزي جنب القوس، ببرواز
  const panel = new THREE.Shape([new THREE.Vector2(5.7, SPRING + 0.6), new THREE.Vector2(5.7, 11.7), new THREE.Vector2(-5.7, 11.7), new THREE.Vector2(-5.7, SPRING + 0.6), ...curve(1.2).filter((p) => p.y > SPRING + 0.6).reverse()])
  // نجمة كبيرة كاملة في نص كل ناحية (المسافة بين النجمتين 3 تكرارات بالظبط)
  const STAR = 8.4 / 3
  const pg = new THREE.ShapeGeometry(panel)
  const uv = pg.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / STAR + 0.5 + 4.2 / STAR, (uv.getY(i) - 10.1) / STAR + 0.5)
  b.add(pg, 0xffffff, move(0, 0, 0.05), { key: 'star', flat: 1 })
  b.box(light, 11.7, 0.22, 0.26, 0, 11.8, 0.08)
  for (const s of [-1, 1]) b.box(light, 0.22, 6.3, 0.26, s * 5.78, 8.8, 0.08)
  // اللوحة الكحلي وبروازها الدهبي
  // (البرواز صورة مقصوصة متكررة ورا بعض كام طبقة، فيبان له سُمك)
  const [FW, FH, FY] = [11, 2.75, 13.02]
  for (let i = 0; i < 4; i++) {
    const z = 0.14 + i * 0.07
    b.quad('frame', [V(-FW / 2, FY - FH / 2, z), V(FW / 2, FY - FH / 2, z), V(FW / 2, FY + FH / 2, z), V(-FW / 2, FY + FH / 2, z)], [0, 0, 1, 0, 1, 1, 0, 1], i < 3 ? 0.55 : 1.05)
  }
  b.quad('sign', [V(-3.75, FY - 0.55, 0.36), V(3.75, FY - 0.55, 0.36), V(3.75, FY + 0.62, 0.36), V(-3.75, FY + 0.62, 0.36)], [0, 0, 1, 0, 1, 1, 0, 1], 1.05)
  // كرنيش ودرابزين فوق
  for (const [h, out, y] of [[0.24, 0.2, 0], [0.2, 0.5, 0.22], [0.16, 0.75, 0.4]]) b.box(light, 12, h, GATE_DEPTH + out * 2, 0, TOP + y, -GATE_DEPTH / 2)
  const railY = TOP + 0.5
  b.quad('iron', [V(-6, railY, 0.3), V(6, railY, 0.3), V(6, railY + 1.05, 0.3), V(-6, railY + 1.05, 0.3)], [0, 0, 5.7, 0, 5.7, 1, 0, 1], 1.15)
  b.box(IRON, 12, 0.08, 0.1, 0, railY + 1.07, 0.3)
  for (const x of [-5.9, -4.2, -2.6, 2.6, 4.2, 5.9]) {
    b.box(light, 0.24, 1.15, 0.24, x, railY + 0.55, 0.3)
    b.add(BALL, gold, move(x, railY + 1.3, 0.3, 0.17))
  }
  // القبة الفيروزي
  const dz = -1.6
  const domeGeo = new THREE.SphereGeometry(2.25, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2)
  const duv = domeGeo.getAttribute('uv')
  for (let i = 0; i < duv.count; i++) duv.setX(i, duv.getX(i) * 2)
  b.add(new THREE.CylinderGeometry(2.35, 2.5, 1.2, 24), light, move(0, TOP + 1.1, dz))
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2
    b.add(BALL, gold, move(Math.sin(a) * 2.42, TOP + 1.25, dz + Math.cos(a) * 2.42, 0.2, 0.3, 0.12, a))
  }
  b.add(new THREE.CylinderGeometry(2.5, 2.5, 0.16, 24), gold, move(0, TOP + 1.75, dz))
  b.add(domeGeo, 0xffffff, move(0, TOP + 1.8, dz, 1, 1.12, 1), { key: 'dome', tone: () => 1.2 })
  b.add(BALL, gold, move(0, TOP + 4.5, dz, 0.34, 0.3, 0.34))
  b.add(BALL, gold, move(0, TOP + 4.95, dz, 0.22))
  b.add(new THREE.ConeGeometry(0.12, 1.1, 8), gold, move(0, TOP + 5.6, dz))

  // البرجين
  for (const s of [-1, 1]) {
    const x = s * 8.1
    const W = 4.5
    const H = 15.6
    // جسم البرج، ووشه الصورتين فوق بعض (قدامه بفراغ عشان الحنيات تغور)
    block(W, H, GATE_DEPTH - 0.4, x, H / 2, -GATE_DEPTH / 2 - 0.4)
    for (const k of [-1, 1]) block(0.1, H, 0.88, x + k * (W / 2 - 0.05), H / 2, -0.26)
    facade(b, 'towerLow', x, 1.1, 0.2, W, TOWER_LOW)
    facade(b, 'towerUp', x, 1.1 + W * 1.5, 0.2, W, TOWER_UP)
    block(W, 1.1, 0.3, x, H - 0.45, 0.05)
    block(W + 0.5, 1.1, GATE_DEPTH + 0.9, x, 0.55, -GATE_DEPTH / 2)
    for (const y of [4.62, 7.98]) {
      b.box(light, W + 0.36, 0.24, GATE_DEPTH + 0.8, x, y, -GATE_DEPTH / 2)
      b.box(light, W + 0.2, 0.16, GATE_DEPTH + 0.6, x, y - 0.24, -GATE_DEPTH / 2)
    }
    // أعمدة رخام في 3 أدوار
    for (const [y, h] of [[1.1, 3.28], [4.74, 3.0], [8.1, 2.6]])
      for (const k of [-1.75, 1.75]) {
        b.add(new THREE.CylinderGeometry(0.24, 0.27, h - 0.5, 10), marble, move(x + k, y + h / 2, 0.42))
        b.box(light, 0.66, 0.26, 0.5, x + k, y + 0.12, 0.4)
        b.box(light, 0.7, 0.3, 0.54, x + k, y + h - 0.14, 0.4)
      }
    // الفانوس النحاس الكبير
    b.at.makeScale(0.8, 0.8, 0.8).setPosition(x * 0.2, 0.55, -0.35)
    b.box(gold, 0.05, 0.8, 0.05, x, 8.1, 0.75)
    b.add(new THREE.ConeGeometry(0.5, 0.5, 8), gold, move(x, 7.6, 0.75))
    b.add(new THREE.CylinderGeometry(0.52, 0.36, 1.1, 8), 0xffd777, move(x, 6.8, 0.75), { flat: BULB })
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2
      b.box(gold, 0.06, 1.12, 0.06, x + Math.sin(a) * 0.46, 6.8, 0.75 + Math.cos(a) * 0.46)
    }
    for (const [y, r] of [[7.36, 0.58], [6.24, 0.42]]) b.add(new THREE.CylinderGeometry(r, r, 0.1, 8), gold, move(x, y, 0.75))
    b.add(new THREE.ConeGeometry(0.2, 0.5, 8), gold, move(x, 5.95, 0.75, 1, 1, 1, 0, Math.PI))
    b.at.identity()
    // تاج البرج
    for (let i = 0; i < 8; i++) b.box(light, 0.3, 0.5, 0.6, x - W / 2 + 0.3 + i * 0.557, H - 0.15, 0.35)
    b.box(light, W + 0.8, 0.3, GATE_DEPTH + 1.4, x, H + 0.2, -GATE_DEPTH / 2)
    b.quad('iron', [V(x - W / 2, H + 0.35, 0.55), V(x + W / 2, H + 0.35, 0.55), V(x + W / 2, H + 1.4, 0.55), V(x - W / 2, H + 1.4, 0.55)], [0, 0, 2.2, 0, 2.2, 1, 0, 1], 1.15)
    b.box(IRON, W, 0.08, 0.1, x, H + 1.42, 0.55)
    for (const k of [-1, 1]) {
      b.box(light, 0.6, 1.5, 0.6, x + (k * (W + 0.2)) / 2, H + 1.05, 0.45)
      b.add(BALL, gold, move(x + (k * (W + 0.2)) / 2, H + 2.05, 0.45, 0.26, 0.34, 0.26))
    }
    // ضلفة الباب المفتوحة: المفصلات عند وش البوابة، والضلفة مايلة شوية لجوه عشان الزخرفة تبان
    const [hx, dw, dh, turn] = [s * (A - 0.06), 3.5, 5.3, 0.17]
    const far = V(hx - s * Math.sin(turn) * dw, 0, -0.75 - Math.cos(turn) * dw)
    const [p, q] = [V(hx, 0.05, -0.75), V(far.x, 0.05, far.z)]
    const upTo = (v: THREE.Vector3): THREE.Vector3 => V(v.x, dh, v.z)
    b.add(BOX, wood, move((p.x + q.x) / 2 + s * 0.11, dh / 2, (p.z + q.z) / 2, 0.18, dh, dw, s * turn))
    b.quad('door', [p, q, upTo(q), upTo(p)], [0, 0, 1, 0, 1, 1, 0, 1], 1)
    // زرع في قدر نحاس
    b.add(new THREE.CylinderGeometry(0.5, 0.32, 0.75, 10), gold, move(s * 5.3, 0.6, 1.3))
    blob(b, 0x64ab38, s * 5.3, 1.3, 1.3, 0.6, s)
  }
  return b.build()
}
const ZERO = [0, 0, 0, 0, 0, 0, 0, 0]
// كل صنجة بتاخد حتة مختلفة من وش حجر واحد (من غير فواصل)
const VOUSSOIR = (i: number): number[] => {
  const [u, v] = [0.03 + (i % 4) * 0.25, 0.775 - Math.floor((i % 8) / 4) * 0.25]
  return [u, v, u + 0.17, v, u + 0.17, v + 0.07, u, v + 0.07]
}
const BALL = new THREE.SphereGeometry(1, 10, 7)

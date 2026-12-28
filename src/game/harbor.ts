// عالم الفصل الأول لتالتة ثانوي: ميناء الإسكندرية 1798 بمجسمات حقيقية.
// الشكل المعتمد: design/units/sec3-c1/concept/street-approved.png، والقرارات في design/units/sec3-c1/world.md
// نفس فكرة شارع الوحدة التانية (downtown.ts على برانش unit-2): الصورة مفرودة، والعمق كله من المجسم،
// وكل حتة متجمعة في مجسم واحد لكل خامة، والضل محسوب جوه ألوان النقط. الحتت البعيدة نسخة أخف.
import * as THREE from 'three'

export const BLOCK = 24
const BLOCKS = 10 // زوجي عشان النسختين يفضلوا بالتبادل بعد اللف
const START_Z = 42
const VARIANTS = 5
const NEAR_Z = -34

type Key = 'a' | 'b' | 'c' | 'mash' | 'rail' | 'stone' | 'plain' | 'props' | 'shadow' | 'spill'
type Pt = THREE.Vector3
const V = (x: number, y: number, z: number): Pt => new THREE.Vector3(x, y, z)
const ZERO = [0, 0, 0, 0, 0, 0, 0, 0]

// ---------- التجميع ----------
interface Bucket {
  pos: number[]
  uv: number[]
  col: number[]
  idx: number[]
}
const LIGHT = V(-0.45, 0.75, 0.48).normalize()
const tmp = new THREE.Color()

class Batch {
  readonly buckets = new Map<Key, Bucket>()
  at = new THREE.Matrix4()
  constructor(readonly low: boolean) {}

  private bucket(key: Key): Bucket {
    let b = this.buckets.get(key)
    if (!b) this.buckets.set(key, (b = { pos: [], uv: [], col: [], idx: [] }))
    return b
  }
  private shade(n: Pt): number {
    return 0.66 + 0.36 * Math.max(0, n.dot(LIGHT)) + 0.06 * Math.max(0, n.y)
  }
  /** أربع نقط عكس عقارب الساعة. shade: درجة واحدة أو درجة لكل نقطة */
  quad(key: Key, p: Pt[], uv: number[], shade: number | number[] = 1, color = 0xffffff): void {
    const b = this.bucket(key)
    const base = b.pos.length / 3
    tmp.set(color)
    p.forEach((v, i) => {
      const w = v.clone().applyMatrix4(this.at)
      const s = typeof shade === 'number' ? shade : shade[i]
      b.pos.push(w.x, w.y, w.z)
      b.uv.push(uv[i * 2], uv[i * 2 + 1])
      b.col.push(tmp.r * s, tmp.g * s, tmp.b * s)
    })
    b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  /** شكل جاهز من three بلون واحد، والضل من اتجاه السطح */
  add(geo: THREE.BufferGeometry, color: number, m: THREE.Matrix4, key: Key = 'plain', flat?: number): void {
    const b = this.bucket(key)
    const base = b.pos.length / 3
    const [pos, nor, uv] = ['position', 'normal', 'uv'].map((n) => geo.getAttribute(n))
    const full = this.at.clone().multiply(m)
    const nm = new THREE.Matrix3().getNormalMatrix(full)
    const p = V(0, 0, 0)
    tmp.set(color)
    const c = tmp.clone()
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(full)
      b.pos.push(p.x, p.y, p.z)
      p.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize()
      const s = flat ?? this.shade(p)
      b.uv.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0)
      b.col.push(c.r * s, c.g * s, c.b * s)
    }
    const ix = geo.getIndex()
    for (let i = 0; i < (ix ? ix.count : pos.count); i++) b.idx.push(base + (ix ? ix.getX(i) : i))
  }
  box(color: number, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0): void {
    this.add(shapes().box, color, move(x, y, z, w, h, d, ry))
  }
  /** صندوق حجر: الصورة بتتكرر على وشوشه بمقاسها الحقيقي (size = طول الصورة في العالم) */
  stoneBox(w: number, h: number, d: number, x: number, y: number, z: number, size = 3.2, color = 0xffffff): void {
    const [x0, x1, y0, y1, z0, z1] = [x - w / 2, x + w / 2, y - h / 2, y + h / 2, z - d / 2, z + d / 2]
    const k = size / 4
    const uv = (a: number, b: number): number[] => [0, 0, a / size, 0, a / size, Math.max(1, Math.round(b / k)), 0, Math.max(1, Math.round(b / k))]
    this.quad('stone', [V(x0, y0, z1), V(x1, y0, z1), V(x1, y1, z1), V(x0, y1, z1)], uv(w, h), 0.92, color)
    this.quad('stone', [V(x1, y0, z1), V(x1, y0, z0), V(x1, y1, z0), V(x1, y1, z1)], uv(d, h), 0.8, color)
    this.quad('stone', [V(x0, y0, z0), V(x0, y0, z1), V(x0, y1, z1), V(x0, y1, z0)], uv(d, h), 0.94, color)
    this.quad('stone', [V(x0, y1, z1), V(x0, y1, z0), V(x1, y1, z0), V(x1, y1, z1)].reverse(), uv(d, w), 1.06, color)
  }
  build(mats: Record<Key, THREE.Material>): THREE.Group {
    const g = new THREE.Group()
    for (const [key, b] of this.buckets) {
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3))
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2))
      geo.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3))
      geo.setIndex(b.idx)
      const mesh = new THREE.Mesh(geo, mats[key])
      if (key === 'shadow') mesh.renderOrder = 1
      if (key === 'spill') mesh.renderOrder = 2
      mesh.matrixAutoUpdate = false
      g.add(mesh)
    }
    return g
  }
}

const move = (x: number, y: number, z: number, sx = 1, sy = sx, sz = sx, ry = 0, rx = 0, rz = 0): THREE.Matrix4 =>
  new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(sx, sy, sz))

// الأشكال المشتركة بتتعمل أول مرة بس (عشان الملف ما يعملش حاجة لطالب تانية)
let made: { box: THREE.BufferGeometry; disc: THREE.BufferGeometry; cyl: THREE.BufferGeometry; leaf: THREE.BufferGeometry; jar: THREE.BufferGeometry } | null = null
function shapes(): NonNullable<typeof made> {
  return (made ??= {
    box: new THREE.BoxGeometry(1, 1, 1),
    disc: new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 8),
    leaf: new THREE.IcosahedronGeometry(1, 0),
    jar: new THREE.LatheGeometry([[0.2, 0], [0.36, 0.22], [0.4, 0.45], [0.33, 0.68], [0.17, 0.82], [0.24, 0.95], [0.24, 1]].map(([x, y]) => new THREE.Vector2(x, y)), 11),
  })
}

// ---------- عناصر من الصورة المعتمدة (props.webp، 2048×1024) ----------
// كل عنصر لوح واقف وشه للكاميرا، متجمع مع باقي الحتة في رسمة واحدة. [شمال، فوق، عرض، ارتفاع] بالبكسل
const PROPS = {
  palm: [8, 8, 542, 1000],
  lamp: [564, 8, 130, 1000],
  soldier: [708, 8, 169, 700],
  ship: [982, 8, 315, 540],
  barrels: [982, 560, 421, 300],
  fisher: [1417, 8, 446, 620],
  basket: [1490, 421, 373, 207],
  boat: [1417, 650, 472, 330],
} satisfies Record<string, [number, number, number, number]>
type Prop = keyof typeof PROPS
/** x,z مكان القاعدة. h: الارتفاع في العالم. flip: معكوس. ry: ميل ناحية الطريق */
function prop(b: Batch, name: Prop, x: number, y: number, z: number, h: number, flip = false, ry = 0, shade = 1): void {
  const [px, py, pw, ph] = PROPS[name]
  const w = (h * pw) / ph
  const [u0, u1] = [px / 2048, (px + pw) / 2048]
  const [v0, v1] = [1 - (py + ph) / 1024, 1 - py / 1024]
  const [l, k] = flip ? [u1, u0] : [u0, u1]
  const [cx, cz] = [(Math.cos(ry) * w) / 2, (-Math.sin(ry) * w) / 2]
  b.quad('props', [V(x - cx, y, z - cz), V(x + cx, y, z + cz), V(x + cx, y + h, z + cz), V(x - cx, y + h, z - cz)], [l, v0, k, v0, k, v1, l, v1], [shade * 0.9, shade * 0.9, shade, shade])
}

// ---------- نور الليل ----------
/** من 0 (نهار) لـ 1 (ليل) */
const nightLight = { value: 0 }
/** لون إزاز الفوانيس متضروب في الرقم ده، والخامة بتعرفه وبتولّعه بالليل */
const BULB = 8
type Lit = [x0: number, y0: number, x1: number, y1: number, power: number]

/** خريطة نور لوش البيت: الشبابيك المنوّرة وهالتها على الحيطة */
function glowMap(lit: Lit[]): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 384
  const g = c.getContext('2d')
  if (g) {
    g.scale(0.25, 0.25)
    g.fillStyle = '#000'
    g.fillRect(0, 0, TW, TH)
    g.globalCompositeOperation = 'lighter'
    for (const [x0, y0, x1, y1, p] of lit) {
      const [cx, cy, r] = [(x0 + x1) / 2, (y0 + y1) / 2, Math.max(x1 - x0, y1 - y0) * 0.9]
      const halo = g.createRadialGradient(cx, cy, r * 0.25, cx, cy, r)
      halo.addColorStop(0, `rgba(255,150,60,${0.34 * p})`)
      halo.addColorStop(1, 'rgba(255,140,50,0)')
      g.fillStyle = halo
      g.fillRect(cx - r, cy - r, r * 2, r * 2)
      g.fillStyle = `rgba(255,178,84,${0.8 * p})`
      g.fillRect(x0, y0, x1 - x0, y1 - y0)
    }
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}
/** كود زيادة للخامة: بيتضاف بعد لون الصورة */
function nightShader(m: THREE.MeshBasicMaterial, key: string, code: string, glow?: THREE.Texture): THREE.MeshBasicMaterial {
  m.onBeforeCompile = (s) => {
    s.uniforms.nightLight = nightLight
    if (glow) s.uniforms.glowMap = { value: glow }
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float nightLight;${glow ? '\nuniform sampler2D glowMap;' : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${code}`)
  }
  m.customProgramCacheKey = () => key
  return m
}
const LIT_HOUSE = 'diffuseColor.rgb += texture2D( glowMap, vMapUv ).rgb * nightLight * ( sampledDiffuseColor.rgb * 2.1 + 0.14 );'
// فتحات المشربية كحلي في الصورة: بالليل بينوّر منها ضي الأوضة، أقوى تحت النص
// (اللي لونها مصفّر سنة = أوضة مطفية)
const LIT_MASH = `float hole = 1.0 - smoothstep( 0.02, 0.09, sampledDiffuseColor.g );
  diffuseColor.rgb += vec3( 1.0, 0.5, 0.15 ) * hole * nightLight * step( 0.95, vColor.b / vColor.r ) * ( 0.5 + 0.35 * vMapUv.y );`
const LIT_BULB = `if ( vColor.r > 3.0 ) diffuseColor.rgb = vColor.rgb / ${BULB.toFixed(1)} * mix( diffuse, vec3( 1.3, 1.12, 0.85 ), nightLight );`
// إزاز فانوس الميناء جوه props.webp
const LIT_LAMP = `vec2 lp = vec2( vMapUv.x * 2048.0, ( 1.0 - vMapUv.y ) * 1024.0 );
  if ( lp.x > 580.0 && lp.x < 680.0 && lp.y > 100.0 && lp.y < 215.0 ) diffuseColor.rgb = mix( diffuseColor.rgb, sampledDiffuseColor.rgb * vec3( 1.7, 1.45, 1.1 ), nightLight );`

function spillTexture(): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')
  if (g) {
    const r = g.createRadialGradient(64, 64, 4, 64, 64, 64)
    r.addColorStop(0, 'rgba(255,168,80,1)')
    r.addColorStop(0.5, 'rgba(255,150,64,0.4)')
    r.addColorStop(1, 'rgba(255,140,50,0)')
    g.fillStyle = r
    g.fillRect(0, 0, 128, 128)
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

// ---------- البيوت ----------
const W = 8 // عرض البيت
const TW = 1024
const TH = 1536
const PX = W / TW
const GROUND_Y = 1014 // حزام الدور الأرضي في الصورة
const MID_Y = 507
// [شمال، فوق، يمين، تحت، البروز] بالبكسل، من تقرير شات (report-004.md)
type Relief = [number, number, number, number, number]
const cols = (r: Relief[], at: number[]): Relief[] => at.flatMap((dx) => r.map(([a, b, c, d, o]): Relief => [a + dx, b, c + dx, d, o]))
const THREE_COLS = [0, 341, 682]
const RELIEF: Record<'a' | 'b' | 'c', Relief[]> = {
  a: [
    ...cols([[64, 88, 278, 401, 0.07], [82, 108, 260, 401, -0.2], [64, 401, 278, 420, 0.16]], THREE_COLS),
    ...cols([[64, 585, 278, 915, 0.07], [82, 605, 260, 915, -0.2], [64, 915, 278, 934, 0.16]], THREE_COLS),
    [30, 1200, 332, 1217, 0.1], [342, 1200, 682, 1217, 0.1], [692, 1200, 994, 1217, 0.1],
    [68, 1217, 274, 1391, -0.24], [750, 1217, 955, 1391, -0.24], [396, 1217, 628, 1536, -0.36],
    [60, 1391, 282, 1410, 0.16], [742, 1391, 963, 1410, 0.16],
  ],
  b: [
    ...cols([[78, 178, 264, 458, -0.2], [60, 458, 282, 482, 0.16]], THREE_COLS),
    ...cols([[78, 670, 264, 962, -0.2], [60, 962, 282, 986, 0.16]], THREE_COLS),
    [179, 1209, 225, 1536, 0.12], [799, 1209, 845, 1536, 0.12], [225, 1180, 799, 1536, -0.7],
  ],
  c: [
    ...cols([[60, 70, 283, 417, 0.07], [77, 90, 266, 417, -0.2], [60, 417, 283, 437, 0.16]], [0, 682]),
    ...cols([[60, 577, 283, 924, 0.07], [77, 597, 266, 924, -0.2], [60, 924, 283, 944, 0.16]], [0, 682]),
    [373, 1033, 649, 1060, 0.1], [396, 1060, 628, 1536, -0.24],
  ],
}

/** يفرد شريحة من صورة البيت (من texY0 لـ texY1) على الحيطة بالبروز بتاعها */
function slice(b: Batch, key: 'a' | 'b' | 'c', texY0: number, texY1: number, y0: number): void {
  const rs = b.low ? [] : RELIEF[key].filter((r) => r[3] > texY0 && r[1] < texY1)
  const xs = new Set([0, TW])
  const ys = new Set([texY0, texY1])
  for (const r of rs) {
    xs.add(r[0]).add(r[2])
    ys.add(Math.max(texY0, r[1])).add(Math.min(texY1, r[3]))
  }
  const X = [...xs].sort((p, q) => p - q)
  const Y = [...ys].sort((p, q) => p - q)
  const off = (x: number, y: number): number => {
    let o = 0
    for (const r of rs) if (x > r[0] && x < r[2] && y > r[1] && y < r[3]) o = r[4]
    return o
  }
  const at = (px: number, py: number, z: number): Pt => V((px - TW / 2) * PX, y0 + (texY1 - py) * PX, z)
  const uv = (px: number, py: number): [number, number] => [px / TW, 1 - py / TH]
  const grid = Y.slice(0, -1).map((_, j) => X.slice(0, -1).map((__, i) => off((X[i] + X[i + 1]) / 2, (Y[j] + Y[j + 1]) / 2)))
  const E = 3
  grid.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const o = row[i]
      const first = i
      while (i + 1 < row.length && row[i + 1] === o) i++
      const [l, r, t, d] = [X[first], X[i + 1], Y[j], Y[j + 1]]
      const dark = o < 0
      b.quad(key, [at(l, d, o), at(r, d, o), at(r, t, o), at(l, t, o)], [...uv(l, d), ...uv(r, d), ...uv(r, t), ...uv(l, t)], dark ? [0.92, 0.92, 0.74, 0.74] : 1)
    }
    // الجوانب بين خانتين بروزهم مختلف
    for (let i = 0; i + 1 < row.length; i++) {
      const [p, q] = [row[i], row[i + 1]]
      if (p === q) continue
      const x = X[i + 1]
      const u = uv(p > q ? x - E : x + E, Y[j + 1]).concat(uv(p > q ? x - E : x + E, Y[j]))
      const [hi, lo] = [Math.max(p, q), Math.min(p, q)]
      const v = [at(x, Y[j + 1], hi), at(x, Y[j + 1], lo), at(x, Y[j], lo), at(x, Y[j], hi)]
      const w = [u[0], u[1], u[0], u[1], u[2], u[3], u[2], u[3]]
      if (p < q) b.quad(key, v.reverse(), [...w.slice(4), ...w.slice(0, 4)], 0.76)
      else b.quad(key, v, w, 0.76)
    }
    if (j + 1 === grid.length) return
    for (let i = 0; i < row.length; i++) {
      const [up, dn] = [row[i], grid[j + 1][i]]
      if (up === dn) continue
      const y = Y[j + 1]
      const ty = up > dn ? y - E : y + E
      const v = [at(X[i], y, up), at(X[i + 1], y, up), at(X[i + 1], y, dn), at(X[i], y, dn)]
      const w = [...uv(X[i], ty), ...uv(X[i + 1], ty), ...uv(X[i + 1], ty), ...uv(X[i], ty)]
      b.quad(key, up > dn ? v.reverse() : v, w, up > dn ? 0.55 : 1.05)
    }
  })
}

const H0 = (TH - GROUND_Y) * PX
const FLOOR = MID_Y * PX
const LIME = 0xf3dfbf
const BLUE = 0x4f7795
const BLUE_DARK = 0x3c6180

/** ضل ناعم على الحيطة تحت الحاجات البارزة */
function wallShadow(b: Batch, x0: number, x1: number, top: number, h: number): void {
  const n = b.low ? 1 : 3
  for (let i = 0; i < n; i++) {
    const [d, z] = [h * (1 - i * 0.3), 0.03 + i * 0.006]
    b.quad('shadow', [V(x0, top - d, z), V(x1, top - d, z), V(x1, top, z), V(x0, top, z)], ZERO)
  }
}
const groundShadow = (b: Batch, x: number, y: number, z: number, rx: number, rz = rx): void => {
  for (const k of b.low ? [1] : [1, 0.65]) b.add(shapes().disc, 0xffffff, move(x, y + 0.015 + (1 - k) * 0.01, z, rx * k, 1, rz * k), 'shadow', 1)
}

/** مشربية خشب مقفولة طالعة من الحيطة */
function mashrabiya(b: Batch, x: number, y: number, w: number, h = 2.7, lit = true): void {
  const d = 0.8
  const [l, r] = [x - w / 2, x + w / 2]
  const n = Math.max(1, Math.round(w / 0.9)) / 3
  const c = lit ? 0xffffff : 0xfffff0
  b.quad('mash', [V(l, y, d), V(r, y, d), V(r, y + h, d), V(l, y + h, d)], [0, 0, n, 0, n, 1, 0, 1], 1.05, c)
  b.quad('mash', [V(l, y, 0), V(l, y, d), V(l, y + h, d), V(l, y + h, 0)], [0, 0, 1 / 3, 0, 1 / 3, 1, 0, 1], 0.95, c)
  b.quad('mash', [V(r, y, d), V(r, y, 0), V(r, y + h, 0), V(r, y + h, d)], [0, 0, 1 / 3, 0, 1 / 3, 1, 0, 1], 0.72, c)
  b.box(BLUE, w + 0.18, 0.16, d + 0.1, x, y - 0.06, d / 2)
  b.box(BLUE, w + 0.22, 0.14, d + 0.14, x, y + h + 0.05, d / 2)
  // سقف مايل
  const t = y + h + 0.12
  b.quad('plain', [V(l - 0.2, t, d + 0.25), V(r + 0.2, t, d + 0.25), V(r + 0.2, t + 0.4, 0), V(l - 0.2, t + 0.4, 0)], ZERO, 1.05, BLUE_DARK)
  b.quad('plain', [V(l - 0.2, t, 0), V(r + 0.2, t, 0), V(r + 0.2, t, d + 0.25), V(l - 0.2, t, d + 0.25)], ZERO, 0.55, BLUE_DARK)
  brackets(b, [l + 0.25, r - 0.25], y - 0.14, d)
  wallShadow(b, l + 0.05, r + 0.3, y - 0.14, 1.3)
}
/** كوابيل خشب تحت المشربية والبلكونة */
function brackets(b: Batch, xs: number[], y: number, d: number): void {
  if (b.low) return
  for (const x of xs) {
    const [t, k] = [0.09, d * 0.82]
    for (const s of [-1, 1]) b.quad('plain', [V(x + s * t, y, 0), V(x + s * t, y, k), V(x + s * t, y - 0.18, k), V(x + s * t, y - 0.85, 0)], ZERO, s < 0 ? 0.95 : 0.7, BLUE)
    b.quad('plain', [V(x - t, y - 0.85, 0), V(x + t, y - 0.85, 0), V(x + t, y - 0.18, k), V(x - t, y - 0.18, k)], ZERO, 0.62, BLUE)
    b.box(BLUE, t * 2, 0.18, 0.06, x, y - 0.09, k)
  }
}

/** بلكونة بدرابزين أزرق؛ roof: عمودين وسقف فوقها */
function balcony(b: Batch, x: number, y: number, w: number, roof = false): void {
  const d = 0.95
  const [l, r, h] = [x - w / 2, x + w / 2, 0.95]
  b.box(BLUE, w + 0.14, 0.2, d + 0.08, x, y, d / 2)
  brackets(b, w > 4 ? [l + 0.3, x, r - 0.3] : [l + 0.3, r - 0.3], y - 0.1, d)
  const y0 = y + 0.1
  const rail = (p: Pt, q: Pt, len: number, s: number): void =>
    b.quad('rail', [p, q, V(q.x, y0 + h, q.z), V(p.x, y0 + h, p.z)], [0, 0, len / 1.9, 0, len / 1.9, 1, 0, 1], s)
  rail(V(l, y0, d), V(r, y0, d), w, 1.12)
  rail(V(l, y0, 0), V(l, y0, d), d, 1)
  rail(V(r, y0, d), V(r, y0, 0), d, 0.8)
  if (!b.low) {
    b.box(BLUE, w + 0.1, 0.08, 0.12, x, y0 + h, d)
    for (const s of [l, r]) b.box(BLUE, 0.12, 0.08, d, s, y0 + h, d / 2)
  }
  if (roof) {
    const t = y + 2.95
    for (const s of [l + 0.08, r - 0.08]) b.box(BLUE, 0.15, 2.9, 0.15, s, y + 1.45, d - 0.05)
    b.box(BLUE, w + 0.2, 0.2, 0.2, x, t - 0.1, d - 0.05)
    b.quad('plain', [V(l - 0.25, t, d + 0.35), V(r + 0.25, t, d + 0.35), V(r + 0.25, t + 0.5, 0), V(l - 0.25, t + 0.5, 0)], ZERO, 1.05, BLUE_DARK)
    b.quad('plain', [V(l - 0.25, t, 0), V(r + 0.25, t, 0), V(r + 0.25, t, d + 0.35), V(l - 0.25, t, d + 0.35)], ZERO, 0.5, BLUE_DARK)
    wallShadow(b, l, r + 0.2, t, 1.1)
  }
  wallShadow(b, l, r + 0.3, y - 0.1, 1.2)
}

/** إطار حجر بارز حوالين قوس: صنجات واحدة طالعة وواحدة أقصر. cx,cy بالبكسل */
function voussoirs(b: Batch, cx: number, cy: number, r0: number, r1: number, squash: number, y0: number, texBottom: number): void {
  if (b.low) return
  const N = 9
  const X = (px: number): number => (px - TW / 2) * PX
  const Y = (py: number): number => y0 + (texBottom - py) * PX
  for (let i = 0; i < N; i++) {
    const [p, q] = [(i / N) * Math.PI + 0.02, ((i + 1) / N) * Math.PI - 0.02]
    const at = (a: number, rr: number, z: number): Pt => V(X(cx + Math.cos(a) * rr), Y(cy - Math.sin(a) * rr * squash), z)
    const out = i === 4 ? r1 + 14 : r1
    const z = i === 4 ? 0.2 : i % 2 ? 0.1 : 0.14
    const c = i % 2 ? 0xf6e6cb : LIME
    b.quad('plain', [at(p, r0, z), at(p, out, z), at(q, out, z), at(q, r0, z)], ZERO, 1, c)
    b.quad('plain', [at(p, out, z), at(p, out, 0), at(q, out, 0), at(q, out, z)], ZERO, 1.08, c)
    b.quad('plain', [at(q, r0, z), at(q, r0, 0), at(p, r0, 0), at(p, r0, z)], ZERO, 0.6, c)
  }
}

/** زرع في حوض على سور البلكونة أو قدام الباب */
function planter(b: Batch, x: number, y: number, z: number, w: number, seed: number): void {
  if (b.low) return
  b.box(0x9a5f3a, w, 0.24, 0.3, x, y + 0.12, z)
  const n = Math.round(w / 0.2)
  for (let i = 0; i < n; i++) {
    const [a, k] = [seed + i * 2.4, 0.22 + 0.09 * Math.sin(seed * 3 + i * 1.7)]
    const px = x - w / 2 + (w * (i + 0.5)) / n
    b.add(shapes().leaf, [0x5d9a3a, 0x77b04a, 0x4b8433][i % 3], move(px, y + 0.3 + k * 0.4, z, k, k * 1.1, k, a, 0.3 * Math.sin(a)))
    if (i % 3 === 1) b.add(shapes().leaf, 0xe2557a, move(px, y + 0.42 + k * 0.6, z + 0.1, 0.09, 0.09, 0.09))
  }
}

/** قماش منشور على السور: سجادة مخططة */
function rug(b: Batch, x: number, y: number, z: number, w: number, h: number, colors: number[]): void {
  if (b.low) return
  const n = 7
  for (let i = 0; i < n; i++) {
    const [t, d] = [y - (h * i) / n, y - (h * (i + 1)) / n]
    b.quad('plain', [V(x - w / 2, d, z + 0.03), V(x + w / 2, d, z + 0.03), V(x + w / 2, t, z + 0.03), V(x - w / 2, t, z + 0.03)], ZERO, 1, colors[i % colors.length])
  }
}

function jar(b: Batch, x: number, y: number, z: number, h: number, color = 0xc9773f): void {
  groundShadow(b, x, y, z, h * 0.42)
  b.add(shapes().jar, color, move(x, y, z, h))
}

function awning(b: Batch, x: number, w: number, y: number): void {
  const [d, drop] = [1.9, 0.85]
  const n = Math.round(w / 0.46)
  for (let i = 0; i < n; i++) {
    const [l, r] = [x - w / 2 + (w * i) / n, x - w / 2 + (w * (i + 1)) / n]
    const c = i % 2 ? 0xf7ecd6 : 0x3f74ab
    const t = y - drop
    b.quad('plain', [V(l, t, d), V(r, t, d), V(r, y, 0.1), V(l, y, 0.1)], ZERO, [0.98, 0.98, 1.06, 1.06], c)
    b.quad('plain', [V(l, t - 0.18, d), V((l + r) / 2, t - 0.3, d), V(r, t - 0.18, d), V(r, t, d)], ZERO, 0.9, c)
    b.quad('plain', [V(l, t - 0.18, d), V(r, t, d), V(l, t, d), V(l, t, d)], ZERO, 0.9, c)
  }
  for (const s of [-1, 1]) {
    const sx = x + (s * w) / 2
    if (!b.low) b.add(shapes().box, 0x8a5c34, move(sx - s * 0.1, y - 1.15, 0.85, 0.09, 0.09, 2.1, 0, 0.5))
  }
  wallShadow(b, x - w / 2, x + w / 2 + 0.3, y - 0.1, 0.55)
}

function lantern(b: Batch, x: number, y: number): void {
  if (b.low) return
  b.box(0x6d4a22, 0.06, 0.06, 0.5, x, y + 0.42, 0.25)
  b.add(shapes().cyl, 0xffd27a, move(x, y, 0.48, 0.17, 0.42, 0.17), 'plain', BULB)
  b.add(shapes().cyl, 0x8a6128, move(x, y + 0.25, 0.48, 0.22, 0.08, 0.22))
  b.add(shapes().cyl, 0x8a6128, move(x, y - 0.24, 0.48, 0.18, 0.06, 0.18))
}

interface House {
  key: 'a' | 'b' | 'c'
  floors: 1 | 2
  /** قد إيه طالع لقدام ناحية الطريق */
  out: number
  /** [نوع، الخانة 0-2، الدور، العرض] */
  bays?: Array<['mash' | 'balcony' | 'loggia', number, number, number]>
  awning?: boolean
  lanterns?: number[]
}
const colX = (c: number): number => (171 + 341 * c - TW / 2) * PX

function house(b: Batch, o: House): void {
  slice(b, o.key, GROUND_Y, TH, 0)
  slice(b, o.key, MID_Y, GROUND_Y, H0)
  if (o.floors === 2) slice(b, o.key, 0, MID_Y, H0 + FLOOR)
  const H = H0 + o.floors * FLOOR
  // الجنبين: محارة سادة من نص صورة البيت البسيط
  const D = 5
  for (const s of [-1, 1]) {
    const x = (s * W) / 2
    const [za, zb] = s > 0 ? [0, -D] : [-D, 0]
    b.quad('c', [V(x, 0, za), V(x, 0, zb), V(x, H, zb), V(x, H, za)], [0.33, 0.68, 0.67, 0.68, 0.67, 0.97, 0.33, 0.97], s < 0 ? 0.96 : 0.8, o.key === 'c' ? 0xffffff : 0xfbe9cf)
  }
  if (!b.low) for (let f = 0; f < o.floors; f++) for (let i = 0; i < Math.floor(FLOOR / 0.62) + 5; i++) b.box(i % 2 ? 0xf7ead3 : LIME, 0.05, 0.52, i % 2 ? 0.36 : 0.56, W / 2 + 0.01, f * FLOOR + 0.34 + i * 0.62, i % 2 ? -0.2 : -0.3)
  for (let f = 0; f < o.floors; f++) b.box(LIME, W + 0.12, 0.17, 0.24, 0, H0 + f * FLOOR, 0.06)
  // كرنيش بدرجتين، وسور السطح
  b.box(LIME, W + 0.3, 0.2, 0.7, 0, H + 0.02, 0)
  b.box(LIME, W + 0.6, 0.18, 1, 0, H + 0.2, 0)
  b.box(LIME, W, 0.75, 0.3, 0, H + 0.62, -0.1)
  b.box(LIME, W + 0.16, 0.12, 0.44, 0, H + 1.03, -0.1)
  b.quad('plain', [V(-W / 2, H + 0.28, 0), V(W / 2, H + 0.28, 0), V(W / 2, H + 0.28, -D), V(-W / 2, H + 0.28, -D)], ZERO, 1, LIME)
  if (!b.low) {
    if (o.key === 'a') for (let i = 0; i < 6; i++) b.box(LIME, 0.7, 0.45, 0.36, -W / 2 + 0.6 + i * 1.36, H + 1.3, -0.1)
    else for (let i = 0; i < 12; i++) b.box(LIME, 0.2, 0.2, 0.42, -W / 2 + 0.33 + i * 0.667, H - 0.16, 0.18)
  }
  wallShadow(b, -W / 2, W / 2, H - 0.05, 0.7)
  // إطارات الأقواس، وحجارة الأركان، وعتبات الأبواب
  if (o.key === 'a') for (const cx of [171, 512, 853]) voussoirs(b, cx, 1217, 116, 160, 1.02, 0, TH)
  if (o.key === 'b') {
    voussoirs(b, 512, 1209, 290, 342, 0.5, 0, TH)
    for (let f = 0; f < o.floors; f++) for (const cx of [171, 512, 853]) voussoirs(b, cx, f ? 178 : 670, 94, 126, 1, H0 + f * FLOOR, f ? MID_Y : GROUND_Y)
  }
  if (!b.low) {
    for (const s of [-1, 1])
      for (let i = 0; i < Math.floor(H / 0.62); i++) b.box(i % 2 ? 0xf7ead3 : LIME, i % 2 ? 0.42 : 0.62, 0.54, 0.12, s * (W / 2 - (i % 2 ? 0.18 : 0.28)), 0.34 + i * 0.62, 0.04)
    b.box(0xd9c3a0, W, 0.42, 0.16, 0, 0.21, 0.04)
    if (o.key !== 'b') {
      b.box(0xe9d8ba, 2.3, 0.16, 0.8, 0, 0.08, 0.4)
      b.box(0xe9d8ba, 2, 0.16, 0.5, 0, 0.24, 0.25)
    }
  }
  // تعتيم خفيف تحت، زي الصورة
  if (o.key !== 'b') for (const h of [1.3, 0.6]) b.quad('shadow', [V(-W / 2, 0, 0.012), V(W / 2, 0, 0.012), V(W / 2, h, 0.012), V(-W / 2, h, 0.012)], ZERO)
  for (const [kind, c, f, w] of o.bays ?? []) {
    const y = H0 + f * FLOOR
    const x = colX(c)
    if (kind === 'mash') mashrabiya(b, x, y + 0.6, w, 3, (c + f + (o.key === 'a' ? 1 : 0)) % 3 !== 0)
    else {
      balcony(b, x, y + 0.2, w, kind === 'loggia')
      if (kind === 'loggia') for (const k of [-1, 1]) planter(b, x + k * (w / 2 - 0.7), y + 0.32, 0.68, 0.9, k + c)
      else rug(b, x + 0.35, y + 1.3, 1.02, 0.95, 1.15, c % 2 ? [0xb5402f, 0xf0dcb0, 0x2f5d86] : [0x2f6f86, 0xf0dcb0, 0xc7862f])
    }
  }
  if (o.awning) awning(b, 0, 6.2, H0 + 0.05)
  for (const x of o.lanterns ?? []) lantern(b, x, 3)
  // نور على الرصيف قدام الدكان والفوانيس (بالليل بس)
  const pool = (x: number, w: number, z1: number): void => b.quad('spill', [V(x - w / 2, 0.05, z1), V(x + w / 2, 0.05, z1), V(x + w / 2, 0.05, -0.2), V(x - w / 2, 0.05, -0.2)], [0, 0, 1, 0, 1, 1, 0, 1])
  if (o.awning) pool(0, 8, 3.4)
  else if (o.lanterns) pool(0, 6, 2.6)
}

// ترتيب البيوت: 3 تصميمات بس، والاختلاف من الارتفاع والبروز والحاجات البارزة
const ROWS: House[][] = [
  [
    { key: 'b', floors: 2, out: 0.6, bays: [['mash', 2, 1, 2.6], ['loggia', 1, 0, 4.6]], awning: true },
    { key: 'a', floors: 1, out: -0.5, bays: [['loggia', 1, 0, 5.2]], lanterns: [-1.35, 1.35] },
    { key: 'c', floors: 2, out: 0.3, bays: [['mash', 0, 0, 2.6], ['balcony', 2, 1, 2.7]], lanterns: [-1.5, 1.5] },
  ],
  [
    { key: 'a', floors: 2, out: 0.5, bays: [['mash', 0, 0, 2.7], ['mash', 2, 1, 2.7], ['balcony', 2, 0, 2.8]], lanterns: [-1.35, 1.35] },
    { key: 'c', floors: 1, out: -0.5, bays: [['balcony', 0, 0, 2.7], ['mash', 2, 0, 2.5]], lanterns: [-1.5] },
    { key: 'b', floors: 2, out: 0.2, bays: [['loggia', 1, 1, 5], ['balcony', 1, 0, 2.8]], awning: true },
  ],
  [
    { key: 'c', floors: 2, out: 0.1, bays: [['loggia', 1, 1, 4.8], ['mash', 0, 0, 2.6], ['balcony', 2, 0, 2.7]], lanterns: [-1.5, 1.5] },
    { key: 'b', floors: 2, out: 0.6, bays: [['mash', 0, 0, 2.6], ['mash', 1, 1, 5]], awning: true },
    { key: 'a', floors: 2, out: -0.3, bays: [['mash', 1, 0, 2.9], ['balcony', 0, 1, 2.7], ['mash', 2, 1, 2.6]], lanterns: [-1.35, 1.35] },
  ],
]
/** ترتيب صفوف البيوت على النسخ، ومين فيها المعسكر */
const PLAN = [0, 1, 2, 0, 1]
const CAMP = [1, 3]
const NAPOLEON = 2

// ---------- الميناء (ناحية الشمال) ----------
const WALL_X = -4.55
const SEA_Y = -0.75
const WALK_Y = 0.22
const WALL_TOP = 0.66
const WOOD = 0xa87446

const LAMP_H = 4.1
function lampPost(b: Batch, x: number, z: number): void {
  prop(b, 'lamp', x, WALL_TOP, z, LAMP_H)
  groundShadow(b, x, WALL_TOP, z, 0.34)
}
/** حلقة ربط المراكب ولفة حبل */
function mooring(b: Batch, z: number): void {
  if (b.low) return
  const [ring, coil] = [new THREE.TorusGeometry(0.2, 0.05, 5, 12), new THREE.TorusGeometry(0.3, 0.07, 5, 14)]
  b.add(shapes().cyl, 0x4a3a2c, move(WALL_X, WALL_TOP + 0.05, z, 0.2, 0.1, 0.2))
  b.add(ring, 0x5a4634, move(WALL_X, WALL_TOP + 0.27, z))
  for (let i = 0; i < 3; i++) b.add(coil, i % 2 ? 0xc9a368 : 0xb98f55, move(WALL_X + 0.05, WALL_TOP + 0.07 + i * 0.1, z + 1.2, 1 - i * 0.12, 1 - i * 0.12, 1, 0, Math.PI / 2))
}

function pier(b: Batch, z: number): void {
  const [len, w, y] = [4.6, 2, 0.12]
  const x = WALL_X - 0.45 - len / 2
  const n = b.low ? 1 : 9
  for (let i = 0; i < n; i++) b.box(i % 2 ? WOOD : 0xb98250, len / n - (b.low ? 0 : 0.05), 0.14, w, x - len / 2 + (len * (i + 0.5)) / n, y, z)
  for (const px of [x - len / 2 + 0.2, x]) for (const s of [-1, 1]) b.add(shapes().cyl, 0x7d532f, move(px, y - 0.45, z + s * (w / 2 - 0.05), 0.13, 1.9, 0.13))
}

/** ضل مايل على الأرض من ناحية البيوت */
function sunShadow(b: Batch, z0: number, z1: number, x0: number, x1: number): void {
  for (const k of b.low ? [0] : [0, 0.35]) b.quad('shadow', [V(x1, WALK_Y + 0.012, z0), V(x0 + k, WALK_Y + 0.012, z0 - 1.6), V(x0 + k, WALK_Y + 0.012, z1 - 1.6), V(x1, WALK_Y + 0.012, z1)], ZERO)
}

/** خيمة عسكرية: 6 جنابات قماش وسقف مخروطي، وعلم فرنسا جنبها */
function tent(b: Batch, x: number, z: number): void {
  const N = 8
  const [r, h, top] = [1.75, 1.75, 3.5]
  const P = (i: number, rr: number, y: number): Pt => V(x + Math.sin((i / N) * Math.PI * 2 + 0.2) * rr, WALK_Y + y, z + Math.cos((i / N) * Math.PI * 2 + 0.2) * rr)
  groundShadow(b, x, WALK_Y, z, 2.3)
  for (let i = 0; i < N; i++) {
    const lit = 0.86 + 0.2 * Math.cos(((i + 0.5) / N) * Math.PI * 2 + 0.9)
    // كل جنب متقسم تلاتة عشان ثنية القماش
    for (let k = 0; k < 3; k++) {
      const [a, c] = [i + k / 3, i + (k + 1) / 3]
      const s = lit * [0.96, 1.04, 0.93][k]
      b.quad('plain', [P(a, r * 1.08, 0), P(c, r * 1.08, 0), P(c, r, h), P(a, r, h)], ZERO, [s * 0.84, s * 0.84, s, s], 0xf3e6cb)
      b.quad('plain', [P(a, r * 1.12, h - 0.02), P(c, r * 1.12, h - 0.02), P(c, 0.04, top), P(a, 0.04, top)], ZERO, [s, s, s * 1.08, s * 1.08], 0xf8edd6)
      b.quad('plain', [P(a, r * 1.12, h - 0.24), P(c, r * 1.12, h - (k === 1 ? 0.32 : 0.24)), P(c, r * 1.12, h), P(a, r * 1.12, h)], ZERO, s * 0.95, 0xe8d6b2)
    }
  }
  b.box(0x8a5c34, 0.08, 0.5, 0.08, x, WALK_Y + top + 0.1, z)
  if (b.low) return
  // الباب المفتوح: ضلمة جوه وطرفين قماش مطويين، وحبال وأوتاد حواليها
  const o = N - 1.35
  const D = (i: number, y: number, k = 1.1): Pt => P(i, r * k, y)
  b.quad('plain', [D(o - 0.42, 0.02, 1.13), D(o + 0.42, 0.02, 1.13), D(o + 0.05, h - 0.2, 1.07), D(o - 0.05, h - 0.2, 1.07)], ZERO, 1, 0x4a3626)
  for (const k of [-1, 1]) b.quad('plain', [D(o + k * 0.42, 0.02, 1.15), D(o + k * 0.78, 0.02, 1.13), D(o + k * 0.12, h - 0.2, 1.09), D(o + k * 0.04, h - 0.2, 1.1)], ZERO, k < 0 ? 0.92 : 0.8, 0xf3e6cb)
  for (let i = 0; i < N; i++) {
    const [p, q] = [P(i, r * 1.12, h - 0.1), P(i, r * 1.62, 0.04)]
    const t = V(0.025, 0, 0.025)
    b.quad('plain', [q.clone().sub(t), q.clone().add(t), p.clone().add(t), p.clone().sub(t)], ZERO, 1, 0xb98f55)
    b.box(0x7d532f, 0.09, 0.24, 0.09, q.x, q.y + 0.06, q.z)
  }
  for (let i = 0; i < N; i++) {
    // خياطة السقف
    const [p, q] = [P(i, r * 1.13, h), P(i, 0.05, top + 0.01)]
    const t = V(0.02, 0.02, 0)
    b.quad('plain', [p.clone().sub(t), p.clone().add(t), q.clone().add(t), q.clone().sub(t)], ZERO, 1, 0xcbb48a)
  }
}
function flag(b: Batch, x: number, z: number): void {
  const H = 6.2
  b.add(shapes().cyl, 0x9a6a38, move(x, WALK_Y + H / 2, z, 0.06, H, 0.06))
  b.add(shapes().leaf, 0xd9a441, move(x, WALK_Y + H + 0.08, z, 0.12))
  const S = b.low ? 3 : 12
  const [w, h] = [2.5, 1.55]
  for (let i = 0; i < S; i++) {
    const [p, q] = [i / S, (i + 1) / S]
    const P = (t: number, y: number): Pt => V(x + 0.05 + t * w, WALK_Y + H - 0.15 - y - t * 0.32 + 0.07 * Math.sin(t * 9), z + 0.16 * Math.sin(t * 8))
    b.quad('plain', [P(p, h), P(q, h), P(q, 0), P(p, 0)], ZERO, 0.94 + 0.14 * Math.cos(p * 8), [0x2a55b8, 0xf6f3ec, 0xd2312f][Math.min(2, Math.floor(p * 3))])
  }
}

/** حتة بطول BLOCK: من z=0 لـ -BLOCK */
function block(v: number, low: boolean, mats: Record<Key, THREE.Material>): THREE.Group {
  const b = new Batch(low)
  // البيوت: وشها ناحية الطريق (-x)
  ROWS[PLAN[v]].forEach((h, i) => {
    b.at = move(7 - h.out, WALK_Y - 0.02, -W * (i + 0.5), 1, 1, 1, -Math.PI / 2)
    house(b, h)
    b.at = new THREE.Matrix4()
    sunShadow(b, -W * i - 0.4, -W * (i + 1) + 0.6, h.floors === 2 ? 4.1 : 4.8, 6.8 - h.out)
  })
  // سور البحر: واطي وغطاه عريض عشان المية تبان، وتحته حيطة لحد المية
  b.stoneBox(0.86, 0.4, BLOCK, WALL_X, 0.36, -BLOCK / 2, 3.2, 0xf6ead8)
  b.stoneBox(1.02, 0.14, BLOCK, WALL_X, WALL_TOP - 0.07, -BLOCK / 2, 2.6)
  b.quad('stone', [V(WALL_X - 0.44, SEA_Y - 0.1, -BLOCK), V(WALL_X - 0.44, SEA_Y - 0.1, 0), V(WALL_X - 0.44, 0.2, 0), V(WALL_X - 0.44, 0.2, -BLOCK)], [0, 0, BLOCK / 3.2, 0, BLOCK / 3.2, 1, 0, 1], 0.7)
  for (const z of [-3, -11, -19]) lampPost(b, WALL_X, z)
  mooring(b, -6.5)
  mooring(b, -16)
  pier(b, v % 2 ? -8.5 : -12.5)
  // المراكب: قريبة من السور ومتفرقة لحد بعيد
  const boats: number[][] = [
    [-8.2, -4, 2.9, 0], [-12.5, -16.5, 2.8, 1], [-21, -10, 3, 0],
    [-8, -15.5, 3, 1], [-15.5, -5, 2.8, 0], [-27, -20, 3, 1],
  ]
  for (const [x, z, h, f] of boats.slice(v % 2 ? 3 : 0, v % 2 ? 6 : 3)) {
    prop(b, 'boat', x, SEA_Y - 0.12, z, h, !!f)
    groundShadow(b, x, SEA_Y + 0.02, z + 0.1, 2, 0.5)
  }
  // الرصيف: نخل وبراميل وسلال وجرار
  if (CAMP.includes(v)) {
    tent(b, 6.05, -10.4)
    flag(b, 4.25, -9)
    for (const [x, z] of [[4.45, -7.9], [5.2, -8.2]]) {
      groundShadow(b, x, WALK_Y, z, 0.45)
      prop(b, 'soldier', x, WALK_Y, z, 2.35)
    }
    groundShadow(b, 5.2, WALK_Y, -4.6, 1.1, 0.7)
    prop(b, 'fisher', 5.15, WALK_Y, -4.3, 2.35)
  } else {
    // النسخة 2 فيها بلكونة نابليون: من غير نخلة قدامه
    if (v !== NAPOLEON) {
      groundShadow(b, 5.2, WALK_Y, -5.2, 0.9)
      prop(b, 'palm', 5, WALK_Y - 0.05, -5.2, 7.6)
    }
    groundShadow(b, 5.3, WALK_Y, -12.9, 0.95, 0.5)
    prop(b, 'barrels', 5.4, WALK_Y, -12.8, 1.25)
    prop(b, 'basket', 4.5, WALK_Y, -11.9, 0.75)
  }
  groundShadow(b, 5.1, WALK_Y, -20.6, 0.9)
  prop(b, 'palm', 5.2, WALK_Y - 0.05, -20.6, 7.1, true)
  if (!low) {
    for (const [x, z, h] of [[5.6, -17.3, 1.1], [5.1, -16.7, 0.8], [5.65, -16.2, 0.95], [5.7, -1.2, 1]]) jar(b, x, WALK_Y, z, h)
  }
  return b.build(mats)
}

// ---------- البحر ----------
function sea(map: THREE.Texture): THREE.Mesh {
  // شرايح بالعرض: فيروزي جنب السور، وأزرق كل ما نبعد
  const xs = [WALL_X, -8, -14, -30, -75, -240]
  const cs = [0x5fe6e2, 0x3fd3dc, 0x2dbfd6, 0x26a9d0, 0x3fa9d6, 0x74bfe0].map((c) => new THREE.Color(c))
  const [pos, uv, col, idx]: number[][] = [[], [], [], []]
  xs.forEach((x, i) => {
    for (const z of [50, -270]) {
      pos.push(x, 0, z)
      uv.push(x / 8, -z / 8)
      col.push(cs[i].r, cs[i].g, cs[i].b)
    }
    if (i) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2)
  })
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  geo.setIndex(idx)
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map, vertexColors: true, side: THREE.DoubleSide }))
  m.position.y = SEA_Y
  return m
}

// ---------- معركة أبي قير البحرية (بالليل) ----------
// حريق بعيد في آخر البحر: لهب ودخان من صورة واحدة (battle.webp: الدخان شمال واللهب يمين)، ووهج، وانعكاس على المية
interface Battle {
  root: THREE.Group
  update(dt: number): void
}
function battle(map: THREE.Texture, glowTex: THREE.Texture): Battle {
  const root = new THREE.Group()
  const mat = (p: THREE.MeshBasicMaterialParameters): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false, ...p })
  const add = THREE.AdditiveBlending
  const smokeM = mat({ map })
  const flameM = mat({ map, blending: add })
  const glowM = mat({ map: glowTex, blending: add })
  const waterM = mat({ map: glowTex, blending: add })
  const flashM = mat({ map: glowTex, blending: add, color: 0xffe0b0 })
  const piece = (u0: number, u1: number, v0: number, v1: number): THREE.PlaneGeometry => {
    const g = new THREE.PlaneGeometry(1, 1)
    const uv = g.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0))
    return g.translate(0, 0.5, 0) as THREE.PlaneGeometry
  }
  const [smokeG, flameG] = [piece(0.002, 0.498, 0, 1), piece(0.502, 0.998, 0.67, 0.998)]
  const flat = new THREE.PlaneGeometry(1, 1)
  const put = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, w: number, h: number, order: number): THREE.Mesh => {
    const o = new THREE.Mesh(g, m)
    o.position.set(x, y, z)
    o.scale.set(w, h, 1)
    o.renderOrder = order
    root.add(o)
    return o
  }
  // [مكان، بُعد، حجم]: على نفس مراكب الأسطول البعيدة
  const fires = [[-45.5, -189, 0.62], [-68, -174, 0.72], [-35, -196, 0.42]].map(([x, z, k], i) => {
    put(smokeG, smokeM, x + 9 * k, 1, z - 0.5, 42 * k, 60 * k, -0.7)
    const glow = put(flat, glowM, x, 5 * k, z - 0.8, 46 * k, 30 * k, -0.8)
    const flame = put(flameG, flameM, x, -0.6, z + 0.4, 11 * k, 9 * k, 3)
    const shine = put(flat, waterM, x * 0.86, SEA_Y + 0.05, z * 0.86, 9 * k, 60, 2)
    shine.rotation.x = -Math.PI / 2
    return { glow, flame, shine, k, seed: i * 2.7 }
  })
  const flash = put(flat, flashM, -58, 4, -185, 22, 14, 3)
  flash.visible = false
  let t = 0
  let next = 1.5
  return {
    root,
    update(dt) {
      const n = THREE.MathUtils.clamp((nightLight.value - 0.55) / 0.45, 0, 1)
      root.visible = n > 0.01
      if (!root.visible) return
      t += dt
      smokeM.opacity = 0.9 * n
      flameM.opacity = n
      for (const f of fires) {
        const w = 0.5 + 0.5 * Math.sin(t * 7.3 + f.seed) * Math.sin(t * 11.9 + f.seed * 2)
        f.flame.scale.set(11 * f.k * (0.94 + 0.1 * w), 9 * f.k * (0.82 + 0.34 * w), 1)
        f.glow.scale.set((44 + 6 * w) * f.k, (28 + 5 * w) * f.k, 1)
        f.shine.scale.x = 8 * f.k + 2.5 * w
      }
      const soft = 0.5 + 0.5 * Math.sin(t * 9.1) * Math.sin(t * 5.3)
      glowM.opacity = n * (0.5 + 0.18 * soft)
      waterM.opacity = n * (0.4 + 0.18 * soft)
      // ومضة مدفع بعيدة كل كام ثانية
      next -= dt
      if (next < 0) {
        next = 2.2 + 2.6 * Math.abs(Math.sin(t * 3.1))
        flash.position.x = -40 - 34 * Math.abs(Math.sin(t * 1.7))
      }
      const since = next > 2 ? 0 : 2 - next
      flash.visible = since > 0 && since < 0.16
      flashM.opacity = n * 0.7
    },
  }
}

// ---------- العالم ----------
const ROAD_TONE = new THREE.Color(0.86, 0.78, 0.74)
const WALK_TONE = new THREE.Color(0.95, 0.88, 0.82)
const HOUSE_TONE = new THREE.Color(1, 0.95, 0.89)

export interface Harbor {
  root: THREE.Group
  move(dz: number, dt: number): void
  /** أماكن لمبات الفوانيس، عشان هالة الليل */
  lamps: THREE.Object3D[]
  setTint(tint: THREE.Color, haze: THREE.Color, night: number): void
}

/** tex: تحميل صورة من public/assets/sec3-c1 (Game بيختار الخفيفة للموبايل الضعيف) */
export function buildHarbor(tex: (file: string) => THREE.Texture): Harbor {
  const load = (file: string): THREE.Texture => {
    const t = tex(file)
    t.colorSpace = THREE.SRGBColorSpace
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.anisotropy = 8
    return t
  }
  const m = (p: THREE.MeshBasicMaterialParameters): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ vertexColors: true, ...p })
  const mats: Record<Key, THREE.MeshBasicMaterial> = {
    a: nightShader(m({ map: load('house-a.webp') }), 'house', LIT_HOUSE, glowMap([[82, 108, 260, 401, 0.9], [764, 108, 942, 401, 0.6], [423, 606, 602, 915, 1], [68, 1102, 274, 1391, 0.85], [750, 1102, 955, 1391, 1]])),
    b: nightShader(m({ map: load('house-b.webp') }), 'house', LIT_HOUSE, glowMap([[419, 97, 604, 458, 0.9], [78, 588, 264, 962, 0.75], [760, 588, 945, 962, 1], [225, 1080, 799, 1536, 1.1]])),
    c: nightShader(m({ map: load('house-c.webp') }), 'house', LIT_HOUSE, glowMap([[759, 90, 947, 417, 1], [77, 597, 266, 924, 0.9]])),
    mash: nightShader(m({ map: load('mashrabiya.webp') }), 'mash', LIT_MASH),
    rail: m({ map: load('rail-blue.webp'), alphaTest: 0.4, side: THREE.DoubleSide }),
    props: nightShader(m({ map: load('props.webp'), alphaTest: 0.5, side: THREE.DoubleSide }), 'lamp', LIT_LAMP),
    stone: m({ map: load('wall-stone.webp'), side: THREE.DoubleSide }),
    plain: nightShader(m({ side: THREE.DoubleSide }), 'bulb', LIT_BULB),
    spill: m({ map: spillTexture(), transparent: true, depthWrite: false, opacity: 0, blending: THREE.AdditiveBlending, fog: false }),
    shadow: m({ color: 0x2a1c12, transparent: true, depthWrite: false, opacity: 0.2 }),
  }
  const root = new THREE.Group()

  // الطريق والرصيف: ثابتين، والصورة هي اللي بتتحرك
  const scroll: Array<[THREE.Texture, number]> = []
  const strip = (file: string, x0: number, x1: number, y: number, tile: number): THREE.MeshBasicMaterial => {
    const t = load(file)
    const geo = new THREE.PlaneGeometry(x1 - x0, 320).rotateX(-Math.PI / 2)
    t.repeat.set((x1 - x0) / tile, 320 / tile)
    scroll.push([t, tile])
    const mat = new THREE.MeshBasicMaterial({ map: t })
    const o = new THREE.Mesh(geo, mat)
    o.position.set((x0 + x1) / 2, y, -110)
    root.add(o)
    return mat
  }
  const floor = [
    strip('road-limestone.webp', -3.6, 3.6, 0, 3.4),
    strip('quay-stone.webp', 3.6, 9.5, WALK_Y, 3.4),
    strip('quay-stone.webp', WALL_X, -3.6, WALK_Y, 3.4),
  ]
  // خطوط الحارات وحافة الرصيف: صف حجارة بيتحرك مع الطريق
  const line = load('line-stone.webp')
  const LINE = 1.75
  const lineMat = new THREE.MeshBasicMaterial({ map: line })
  const rows = (w: number, h: number, x: number, y: number, size: number): void => {
    const geo = new THREE.BoxGeometry(w, h, 320)
    const uv = geo.getAttribute('uv')
    const p = geo.getAttribute('position')
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getZ(i) / size, p.getX(i) > 0 ? 1 : 0)
    const o = new THREE.Mesh(geo, lineMat)
    o.position.set(x, y, -110)
    root.add(o)
  }
  for (const s of [-1, 1]) {
    rows(0.3, 0.07, s, 0.005, LINE)
    rows(0.34, 0.3, s * 3.68, 0.1, LINE)
  }

  const wave = load('water.webp')
  const water = sea(wave)
  root.add(water)

  // القلعة والأسطول: صور ثابتة في آخر الأفق، من غير ضباب، وبتاخد لونه بخفة من setTint
  const flat = (file: string): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ map: load(file), transparent: true, depthWrite: false, fog: false })
  const castleMat = flat('fort.webp')
  castleMat.map!.wrapS = castleMat.map!.wrapT = THREE.ClampToEdgeWrapping
  const castle = new THREE.Mesh(new THREE.PlaneGeometry(80, 80 / 2.77), castleMat)
  castle.position.set(0, 11.9, -192)
  castle.renderOrder = -1
  root.add(castle)
  const fleetMat = new THREE.MeshBasicMaterial({ map: mats.props.map, vertexColors: true, alphaTest: 0.5, fog: false })
  const f = new Batch(false)
  for (const [x, z, h] of [[-43.5, -150, 21], [-45.5, -190, 15], [-68, -175, 19], [-96, -160, 23]]) prop(f, 'ship', x, SEA_Y - 1.4, z, h)
  root.add(f.build({ ...mats, props: fleetMat }))

  const [near, far] = [false, true].map((low) => Array.from({ length: VARIANTS }, (_, v) => block(v, low, mats)))
  const lamps: THREE.Object3D[] = []
  const guestMat = new THREE.MeshBasicMaterial({ alphaTest: 0.5 })
  const blocks = Array.from({ length: BLOCKS }, (_, i) => {
    const g = new THREE.Group()
    g.add(near[i % VARIANTS].clone(), far[i % VARIANTS].clone())
    g.position.z = START_Z - i * BLOCK
    for (const z of [-3, -11, -19]) {
      const o = new THREE.Object3D()
      o.position.set(WALL_X, WALL_TOP + LAMP_H * 0.86, z + 0.1)
      g.add(o)
      lamps.push(o)
    }
    root.add(g)
    return g
  })
  // المفصّل قدام الكاميرا بس. اللي ورا القلعة ما يترسمش
  const pick = (): void => {
    for (const g of blocks) {
      const z = g.position.z
      const isNear = z > NEAR_Z && z - BLOCK < 9
      g.children[0].visible = isNear
      g.children[1].visible = !isNear
    }
  }
  pick()
  const sea1 = load('battle.webp')
  sea1.wrapS = sea1.wrapT = THREE.ClampToEdgeWrapping
  const fight = battle(sea1, mats.spill.map!)
  root.add(fight.root)

  // نابليون ضيف شرف، مرة واحدة في اللفة: هو وبلكونته قطعة واحدة من الصورة المعتمدة (napoleon.webp) بنفس نسبها
  {
    const t = load('napoleon.webp')
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping
    guestMat.map = t
    const h = ROWS[PLAN[NAPOLEON]][1]
    const [w, tall] = [2.3, (2.3 * 156) / 124]
    const o = new THREE.Mesh(new THREE.PlaneGeometry(w, tall), guestMat)
    // طرفه اليمين لازق في الحيطة، وأرضية البلكونة فوق التندة على طول
    o.position.set(7 - h.out - w / 2 + 0.08, WALK_Y + H0 + 0.02 + tall / 2, -W * 1.5 + colX(2) - 0.4)
    blocks[NAPOLEON].add(o)
  }

  return {
    root,
    move(dz, dt) {
      for (const [t, tile] of scroll) t.offset.y += dz / tile
      line.offset.x -= dz / LINE
      wave.offset.y += dz / 8
      wave.offset.x += dt * 0.012
      fight.update(dt)
      for (const g of blocks) {
        g.position.z += dz
        if (g.position.z > START_Z + BLOCK) g.position.z -= BLOCKS * BLOCK
      }
      pick()
    },
    lamps,
    setTint(tint, haze, night) {
      nightLight.value = THREE.MathUtils.clamp((night - 0.12) / 0.5, 0, 1)
      mats.spill.opacity = nightLight.value * 0.6
      mats.spill.visible = nightLight.value > 0.01
      fight.update(0)
      for (const [k, mat] of Object.entries(mats)) if (k !== 'shadow' && k !== 'spill') mat.color.copy(tint)
      for (const k of ['a', 'b', 'c'] as const) mats[k].color.multiply(HOUSE_TONE)
      // الأرض أغمق وأدفى شوية من الصورة المفرودة، زي نور الشمس في الصورة المعتمدة
      floor.forEach((mat, i) => mat.color.copy(tint).multiply(i ? WALK_TONE : ROAD_TONE))
      lineMat.color.copy(tint)
      guestMat.color.copy(tint)
      castleMat.color.copy(tint).lerp(haze, 0.12)
      fleetMat.color.copy(tint).lerp(haze, 0.12)
      ;(water.material as THREE.MeshBasicMaterial).color.copy(tint)
    },
  }
}

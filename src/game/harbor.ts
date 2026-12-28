// عالم الفصل الأول لتالتة ثانوي: ميناء الإسكندرية 1798 بمجسمات حقيقية.
// الشكل المعتمد: design/units/sec3-c1/concept/street-approved.png، والقرارات في design/units/sec3-c1/world.md
// نفس فكرة شارع الوحدة التانية (downtown.ts على برانش unit-2): الصورة مفرودة، والعمق كله من المجسم،
// وكل حتة متجمعة في مجسم واحد لكل خامة، والضل محسوب جوه ألوان النقط. الحتت البعيدة نسخة أخف.
import * as THREE from 'three'

export const BLOCK = 24
const BLOCKS = 10 // زوجي عشان النسختين يفضلوا بالتبادل بعد اللف
const START_Z = 42
const VARIANTS = 2
const NEAR_Z = -34

type Key = 'a' | 'b' | 'c' | 'mash' | 'rail' | 'stone' | 'plain' | 'shadow'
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
      mesh.matrixAutoUpdate = false
      g.add(mesh)
    }
    return g
  }
}

const move = (x: number, y: number, z: number, sx = 1, sy = sx, sz = sx, ry = 0, rx = 0, rz = 0): THREE.Matrix4 =>
  new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(sx, sy, sz))

// الأشكال المشتركة بتتعمل أول مرة بس (عشان الملف ما يعملش حاجة لطالب تانية)
let made: { box: THREE.BufferGeometry; disc: THREE.BufferGeometry; cyl: THREE.BufferGeometry; post: THREE.BufferGeometry } | null = null
function shapes(): NonNullable<typeof made> {
  return (made ??= {
    box: new THREE.BoxGeometry(1, 1, 1),
    disc: new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 8),
    post: new THREE.LatheGeometry(
      [[0.24, 0], [0.24, 0.14], [0.14, 0.26], [0.16, 0.6], [0.07, 0.8], [0.055, 2.7], [0.12, 2.8], [0.05, 2.9], [0.15, 3]].map(([x, y]) => new THREE.Vector2(x, y)),
      7,
    ),
  })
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
function mashrabiya(b: Batch, x: number, y: number, w: number, h = 2.7): void {
  const d = 1.05
  const [l, r] = [x - w / 2, x + w / 2]
  const n = Math.max(1, Math.round(w / 0.9)) / 3
  b.quad('mash', [V(l, y, d), V(r, y, d), V(r, y + h, d), V(l, y + h, d)], [0, 0, n, 0, n, 1, 0, 1], 1.05)
  b.quad('mash', [V(l, y, 0), V(l, y, d), V(l, y + h, d), V(l, y + h, 0)], [0, 0, 1 / 3, 0, 1 / 3, 1, 0, 1], 0.95)
  b.quad('mash', [V(r, y, d), V(r, y, 0), V(r, y + h, 0), V(r, y + h, d)], [0, 0, 1 / 3, 0, 1 / 3, 1, 0, 1], 0.72)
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
  const d = 1.15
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
  wallShadow(b, x - w / 2, x + w / 2 + 0.3, y - 0.15, 1.7)
}

function lantern(b: Batch, x: number, y: number): void {
  if (b.low) return
  b.box(0x6d4a22, 0.06, 0.06, 0.5, x, y + 0.42, 0.25)
  b.add(shapes().cyl, 0xffd27a, move(x, y, 0.48, 0.17, 0.42, 0.17), 'plain', 1.05)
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
  for (const [kind, c, f, w] of o.bays ?? []) {
    const y = H0 + f * FLOOR
    if (kind === 'mash') mashrabiya(b, colX(c), y + 0.75, w)
    else balcony(b, colX(c), y + 0.2, w, kind === 'loggia')
  }
  if (o.awning) awning(b, 0, 5.6, H0 + 0.05)
  for (const x of o.lanterns ?? []) lantern(b, x, 3)
}

// ترتيب البيوت: 3 تصميمات بس، والاختلاف من الارتفاع والبروز والحاجات البارزة
const ROWS: House[][] = [
  [
    { key: 'b', floors: 2, out: 0.5, bays: [['mash', 2, 1, 2.5], ['balcony', 0, 0, 2.7]], awning: true },
    { key: 'a', floors: 1, out: -0.3, bays: [['loggia', 1, 0, 4.4]], lanterns: [-1.35, 1.35] },
    { key: 'c', floors: 2, out: 0.2, bays: [['mash', 0, 0, 2.5], ['balcony', 2, 1, 2.6]], lanterns: [1.7] },
  ],
  [
    { key: 'a', floors: 2, out: 0.35, bays: [['mash', 0, 0, 2.6], ['mash', 2, 1, 2.6]], lanterns: [-1.35, 1.35] },
    { key: 'c', floors: 1, out: -0.3, bays: [['balcony', 0, 0, 2.6]], lanterns: [-1.7] },
    { key: 'b', floors: 2, out: 0.1, bays: [['loggia', 1, 1, 4.4], ['balcony', 1, 0, 2.7]], awning: true },
  ],
]

// ---------- الميناء (ناحية الشمال) ----------
const WALL_X = -5.35
const SEA_Y = -1
const WALK_Y = 0.22
const WOOD = 0xa87446

function lampPost(b: Batch, x: number, z: number): void {
  const y = 0.92
  b.add(shapes().post, 0x5a4326, move(x, y, z))
  b.add(shapes().cyl, 0xffdf9a, move(x, y + 3.28, z, 0.2, 0.5, 0.2), 'plain', 1.05)
  b.add(shapes().cyl, 0x5a4326, move(x, y + 3.58, z, 0.29, 0.1, 0.29))
  if (!b.low) b.add(new THREE.ConeGeometry(0.24, 0.26, 7), 0x5a4326, move(x, y + 3.75, z))
}

function pier(b: Batch, z: number): void {
  const [len, w, y] = [5.4, 1.8, 0.05]
  const x = WALL_X - 0.3 - len / 2
  const n = b.low ? 1 : 9
  for (let i = 0; i < n; i++) b.box(i % 2 ? WOOD : 0xb98250, len / n - (b.low ? 0 : 0.05), 0.14, w, x - len / 2 + (len * (i + 0.5)) / n, y, z)
  for (const px of [x - len / 2 + 0.2, x]) for (const s of [-1, 1]) b.add(shapes().cyl, 0x7d532f, move(px, y - 0.45, z + s * (w / 2 - 0.05), 0.13, 1.9, 0.13))
}

/** مركب صيد: بدن بمقاطع، وصاري واحد وشراع ملموم */
function boat(b: Batch, x: number, z: number, s: number, hull: number, ry: number): void {
  const keep = b.at.clone()
  b.at = keep.clone().multiply(move(x, SEA_Y, z, s, s, s, ry))
  const N = b.low ? 4 : 8
  const ring = (i: number): Pt[] => {
    const t = (i / N) * 2 - 1
    const w = 1.05 * Math.pow(1 - Math.pow(Math.abs(t), 2.6), 0.6)
    const top = 0.75 + 0.42 * t * t
    return [V(t * 2.6, top, w), V(t * 2.5, 0.5, w * 0.97), V(t * 2.25, -0.15, w * 0.6), V(t * 2.25, -0.15, -w * 0.6), V(t * 2.5, 0.5, -w * 0.97), V(t * 2.6, top, -w)]
  }
  const colors = [0xf5ead6, hull, hull, hull, 0xf5ead6]
  for (let i = 0; i < N; i++) {
    const [p, q] = [ring(i), ring(i + 1)]
    for (let k = 0; k < 5; k++) if (k !== 2) b.quad('plain', [p[k], q[k], q[k + 1], p[k + 1]].reverse(), ZERO, k < 2 ? 1 : 0.72, colors[k])
    // أرضية المركب
    b.quad('plain', [V(p[1].x, 0.42, p[1].z), V(q[1].x, 0.42, q[1].z), V(q[4].x, 0.42, q[4].z), V(p[4].x, 0.42, p[4].z)], ZERO, 0.8, 0xb98250)
  }
  b.add(shapes().cyl, WOOD, move(0.3, 1.9, 0, 0.07, 3.2, 0.07))
  b.add(shapes().cyl, WOOD, move(0, 2.7, 0, 0.05, 3.6, 0.05, 0, 0, Math.PI / 2 - 0.22))
  b.add(shapes().cyl, 0xf4e6c8, move(0, 2.52, 0, 0.17, 3.1, 0.17, 0, 0, Math.PI / 2 - 0.22))
  if (!b.low) for (const px of [-1.3, 1.4]) b.box(WOOD, 0.3, 0.09, 1.7, px, 0.7, 0)
  b.at = keep
}

function palm(b: Batch, x: number, z: number, h: number, seed: number): void {
  groundShadow(b, x, WALK_Y, z, 1)
  const lean = -0.9
  const N = b.low ? 3 : 9
  for (let i = 0; i < N; i++) {
    const t = i / N
    b.add(new THREE.CylinderGeometry(0.2 - t * 0.05, 0.27 - t * 0.06, h / N, 7), i % 2 ? 0x8d6741 : 0x79573a, move(x + lean * t * t, WALK_Y + h * (t + 0.5 / N), z))
  }
  const top = V(x + lean, WALK_Y + h, z)
  const F = b.low ? 7 : 13
  const S = b.low ? 2 : 5
  for (let i = 0; i < F; i++) {
    const a = (i / F) * Math.PI * 2 + seed
    const up = 0.8 + 0.6 * (i % 2)
    let prev: Pt[] | null = null
    for (let k = 0; k <= S; k++) {
      const t = k / S
      const w = 0.42 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.88)) + 0.02
      const c = top.clone().add(V(Math.cos(a) * 2.6 * t, up * Math.sin(t * 2.2) - 1.9 * t * t * t, Math.sin(a) * 2.6 * t))
      const side = V(-Math.sin(a) * w, 0, Math.cos(a) * w)
      const row = [c.clone().add(side).add(V(0, -w * 0.45, 0)), c, c.clone().sub(side).add(V(0, -w * 0.45, 0))]
      if (prev) {
        b.quad('plain', [prev[0], row[0], row[1], prev[1]], ZERO, 0.94 - t * 0.12, 0x639c3c)
        b.quad('plain', [prev[1], row[1], row[2], prev[2]], ZERO, 1.1 - t * 0.1, 0x639c3c)
      }
      prev = row
    }
  }
}

/** حتة بطول BLOCK: من z=0 لـ -BLOCK */
function block(v: number, low: boolean, mats: Record<Key, THREE.Material>): THREE.Group {
  const b = new Batch(low)
  // البيوت: وشها ناحية الطريق (-x)
  ROWS[v].forEach((h, i) => {
    b.at = move(6.7 - h.out, WALK_Y - 0.02, -W * (i + 0.5), 1, 1, 1, -Math.PI / 2)
    house(b, h)
  })
  b.at = new THREE.Matrix4()
  // سور البحر: جسم واطي وغطا عريض، وتحته حيطة لحد المية
  b.stoneBox(0.6, 0.75, BLOCK, WALL_X, 0.5, -BLOCK / 2)
  b.stoneBox(0.8, 0.16, BLOCK, WALL_X, 0.93, -BLOCK / 2, 2.4)
  b.quad('stone', [V(WALL_X - 0.3, SEA_Y - 0.1, -BLOCK), V(WALL_X - 0.3, SEA_Y - 0.1, 0), V(WALL_X - 0.3, 0.2, 0), V(WALL_X - 0.3, 0.2, -BLOCK)], [0, 0, BLOCK / 3.2, 0, BLOCK / 3.2, 2, 0, 2], 0.7)
  for (const z of [-4, -16]) lampPost(b, WALL_X, z)
  pier(b, v ? -9 : -11)
  if (v) boat(b, -9.6, -17.5, 1.25, 0x2f78ad, 1.35)
  else {
    boat(b, -9.2, -3.5, 1.2, 0x2f78ad, 1.75)
    boat(b, -15.5, -19.5, 1.3, 0xb4473a, 0.5)
  }
  if (!v) palm(b, 5.35, -8.2, 6.6, 0.4)
  return b.build(mats)
}

// ---------- قلعة قايتباي في آخر الطريق ----------
function fort(mats: Record<Key, THREE.Material>): THREE.Group {
  const b = new Batch(true)
  const C = 0xfff4e2
  const s = 7
  // الصخور
  for (let i = 0; i < 34; i++) {
    const r = Math.abs(Math.sin(i * 91.7) * 4375.5) % 1
    b.add(new THREE.IcosahedronGeometry(1, 0), i % 2 ? 0xc9b596 : 0xb7a284, move(-46 + i * 2.8, SEA_Y + 0.5, 13 + r * 5, 2.6 + r * 1.6, 1.8 + r * 1.4, 2.6, i))
  }
  b.stoneBox(94, 11, 4, 0, 4, 10, s, C) // السور القدّامي
  for (let i = 0; i < 40; i++) b.box(LIME, 1.4, 1.6, 1, -46 + i * 2.36, 10.2, 11.4)
  b.stoneBox(34, 25, 20, 0, 12, -10, s, C) // البرج الكبير
  for (let i = 0; i < 13; i++) b.box(LIME, 1.6, 1.8, 1.2, -16 + i * 2.67, 25.4, -0.6)
  b.stoneBox(14, 7, 12, 0, 28, -10, s, C)
  for (let i = 0; i < 6; i++) b.box(LIME, 1.4, 1.5, 1.2, -6.2 + i * 2.5, 32.2, -4.6)
  for (const x of [-17, 17]) {
    b.add(new THREE.CylinderGeometry(4.6, 5, 28, 14), C, move(x, 13.5, -2))
    b.add(new THREE.CylinderGeometry(5.4, 5, 2.4, 14), LIME, move(x, 28.5, -2))
    for (let i = 0; i < 10; i++) b.box(LIME, 1.5, 1.6, 1, x + Math.sin(i * 0.628) * 4.9, 30.4, -2 + Math.cos(i * 0.628) * 4.9, i * 0.628)
  }
  for (const x of [-46, 46]) b.add(new THREE.CylinderGeometry(4, 4.4, 14, 12), C, move(x, 6, 9))
  const arch = (w: number, h: number, x: number, y: number, z: number, color: number): void => {
    b.box(color, w, h, 0.3, x, y + h / 2, z)
    b.add(new THREE.CylinderGeometry(w / 2, w / 2, 0.3, 14), color, move(x, y + h, z, 1, 1, 1, 0, Math.PI / 2))
  }
  arch(7.6, 4.4, 0, 0, 12.1, LIME)
  arch(5.4, 4.2, 0, 0, 12.3, 0x5b3c25)
  for (const [x, y] of [[-8, 14], [8, 14], [0, 18], [-8, 20], [8, 20]]) arch(1.3, 2, x, y, 0.1, 0x6d5138)
  return b.build(mats)
}

// ---------- البحر ----------
function waves(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')
  if (g) {
    g.fillStyle = '#d9d9d9'
    g.fillRect(0, 0, 256, 256)
    const r = (i: number): number => Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1
    for (let i = 0; i < 90; i++) {
      const [x, y, w] = [r(i) * 256, r(i + 0.4) * 256, 18 + r(i + 0.7) * 42]
      g.strokeStyle = i % 3 ? 'rgba(255,255,255,0.75)' : 'rgba(150,150,150,0.5)'
      g.lineWidth = 1.5 + r(i + 0.2) * 2.5
      for (const dx of [-256, 0, 256])
        for (const dy of [-256, 0, 256]) {
          g.beginPath()
          g.moveTo(x + dx - w / 2, y + dy)
          g.quadraticCurveTo(x + dx, y + dy - 5, x + dx + w / 2, y + dy)
          g.stroke()
        }
    }
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 4
  return t
}

function sea(map: THREE.Texture): THREE.Mesh {
  // شرايح بالعرض: فيروزي جنب السور، وأزرق كل ما نبعد
  const xs = [WALL_X, -9, -16, -34, -80, -230]
  const cs = [0x3fc3cf, 0x2fb0c8, 0x2399bd, 0x1f86b2, 0x2a80ad, 0x3a86b0].map((c) => new THREE.Color(c))
  const [pos, uv, col, idx]: number[][] = [[], [], [], []]
  xs.forEach((x, i) => {
    for (const z of [50, -270]) {
      pos.push(x, 0, z)
      uv.push(x / 9, -z / 9)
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

// ---------- العالم ----------
export interface Harbor {
  root: THREE.Group
  move(dz: number, dt: number): void
  setTint(tint: THREE.Color, haze: THREE.Color): void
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
    a: m({ map: load('house-a.webp') }),
    b: m({ map: load('house-b.webp') }),
    c: m({ map: load('house-c.webp') }),
    mash: m({ map: load('mashrabiya.webp') }),
    rail: m({ map: load('rail-blue.webp'), alphaTest: 0.4, side: THREE.DoubleSide }),
    stone: m({ map: load('wall-stone.webp'), side: THREE.DoubleSide }),
    plain: m({ side: THREE.DoubleSide }),
    shadow: m({ color: 0x2a1c12, transparent: true, depthWrite: false, opacity: 0.17 }),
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
    strip('quay-stone.webp', 3.6, 9, WALK_Y, 3.4),
    strip('quay-stone.webp', WALL_X, -3.6, WALK_Y, 3.4),
  ]
  // خطوط الحارات وحافة الرصيف: صف حجارة بيتحرك مع الطريق
  const line = load('wall-stone.webp')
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
    rows(0.2, 0.05, s, 0.005, 1.3)
    rows(0.34, 0.3, s * 3.68, 0.1, 1.3)
  }

  const wave = waves()
  const water = sea(wave)
  root.add(water)

  // القلعة بعيدة عن آخر الضباب: خامات من غير ضباب، وبتاخد لون الضباب بخفة من setTint
  const far0 = { stone: mats.stone.clone(), plain: mats.plain.clone() }
  for (const x of Object.values(far0)) x.fog = false
  const castle = fort({ ...mats, ...far0 })
  castle.position.set(0, 0, -186)
  root.add(castle)

  const [near, far] = [false, true].map((low) => Array.from({ length: VARIANTS }, (_, v) => block(v, low, mats)))
  const blocks = Array.from({ length: BLOCKS }, (_, i) => {
    const g = new THREE.Group()
    g.add(near[i % VARIANTS].clone(), far[i % VARIANTS].clone())
    g.position.z = START_Z - i * BLOCK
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

  return {
    root,
    move(dz, dt) {
      for (const [t, tile] of scroll) t.offset.y += dz / tile
      line.offset.x -= dz / 1.3
      wave.offset.y += dz / 9
      wave.offset.x += dt * 0.012
      for (const g of blocks) {
        g.position.z += dz
        if (g.position.z > START_Z + BLOCK) g.position.z -= BLOCKS * BLOCK
      }
      pick()
    },
    setTint(tint, haze) {
      for (const [k, mat] of Object.entries(mats)) if (k !== 'shadow') mat.color.copy(tint)
      for (const mat of floor) mat.color.copy(tint)
      lineMat.color.copy(tint)
      for (const x of Object.values(far0)) x.color.copy(tint).lerp(haze, 0.3)
      ;(water.material as THREE.MeshBasicMaterial).color.copy(tint)
    },
  }
}

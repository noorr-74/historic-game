// حاجات المحل الشكلية على المستر: الطربوش فوق راسه، والأثر ورا رجليه وهو بيجري.
// مالهاش أي دعوة بالتصادم ولا النقاط.
import * as THREE from 'three'
import { shopItem } from '../content/shop'

const SHOP_URL = `${import.meta.env.BASE_URL}assets/shop/`
const texLoader = new THREE.TextureLoader()
const texCache = new Map<string, THREE.Texture>()
function shopTex(file: string): THREE.Texture {
  let t = texCache.get(file)
  if (!t) {
    t = texLoader.load(SHOP_URL + file)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 4
    texCache.set(file, t)
  }
  return t
}

// ---------- الطربوش ----------
// صورة الطربوش من ورا (شات، أمر 019، 1024 بكسل): الجسم مخروط مستقيم من صف 200 (نص قطر 257) لـ 805 (~410)، وبعدها الحافة بتدور لجوه.
// بنعمل مخروط ناقص بنفس النِّسب ونلزق الصورة عليه بإسقاط مستوي من ورا، فيبان زي الرسمة بالظبط
// والكاميرا وراه، ويفضل مجسّم بيتحرك مع الراس.
const FEZ_TOP = 200
const FEZ_BOTTOM = 805
const FEZ_R_TOP = 253
const FEZ_R_BOTTOM = 405
// ألوان الغطا اللي فوق (من الصورة)
const FEZ_CAP: Record<string, string> = {
  'fez-red': '#a60e2a',
  'fez-black': '#26262b',
  'fez-green': '#14603a',
  'fez-gold': '#c98f12',
}

/** طربوش بصورة شات. الوحدة: بكسل الصورة، والراس بيصغّره بعدين */
function buildFez(id: string): THREE.Group {
  const g = new THREE.Group()
  g.name = 'fez'
  const h = FEZ_BOTTOM - FEZ_TOP
  const geo = new THREE.CylinderGeometry(FEZ_R_TOP, FEZ_R_BOTTOM, h, 40, 6, true)
  geo.translate(0, h / 2, 0)
  // جوه شبكة الراس: -z = ضهر المستر (اتأكدنا بالصور)، و+z = وشه.
  // UV بالإسقاط من ورا (-z): الكاميرا وراه بتشوف +x على شمالها، فـ x الصورة = 512 - x، وy الصورة = FEZ_BOTTOM - y
  const p = geo.attributes.position
  const uv = geo.attributes.uv
  for (let i = 0; i < p.count; i++) uv.setXY(i, (512 - p.getX(i)) / 1024, 1 - (FEZ_BOTTOM - p.getY(i)) / 1024)
  uv.needsUpdate = true
  const side = new THREE.MeshLambertMaterial({
    map: shopTex(`${id}-back.webp`),
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.22,
    emissiveMap: shopTex(`${id}-back.webp`),
  })
  g.add(new THREE.Mesh(geo, side))
  const cap = new THREE.Mesh(new THREE.CircleGeometry(FEZ_R_TOP, 40), new THREE.MeshLambertMaterial({ color: FEZ_CAP[id] ?? '#a60e2a' }))
  cap.rotation.x = -Math.PI / 2
  cap.position.y = h
  g.add(cap)
  // زر الشرّابة فوق (الخيط نفسه مرسوم في الصورة على الضهر)
  const knob = new THREE.Mesh(new THREE.SphereGeometry(34, 12, 8), new THREE.MeshLambertMaterial({ color: 0x151515 }))
  knob.position.set(0, h + 10, 0)
  g.add(knob)
  if (id === 'fez-green') {
    const shape = new THREE.Shape()
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 48 : 110
      const ang = Math.PI / 2 + (i * Math.PI) / 5
      if (i === 0) shape.moveTo(Math.cos(ang) * r, Math.sin(ang) * r)
      else shape.lineTo(Math.cos(ang) * r, Math.sin(ang) * r)
    }
    const star = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color: 0xf2c94c, side: THREE.DoubleSide }))
    // على الوش اللي قدام (+z جوه شبكة الراس)، لازقة على سطح المخروط ومايلة بميله
    const y = h * 0.4
    const r = FEZ_R_BOTTOM + (FEZ_R_TOP - FEZ_R_BOTTOM) * (y / h)
    const holder = new THREE.Group()
    holder.position.set(0, y, r + 3)
    holder.rotation.x = -Math.atan((FEZ_R_BOTTOM - FEZ_R_TOP) / h)
    holder.add(star)
    g.add(holder)
  }
  return g
}

/**
 * يلبّس الطربوش للراس (head-hd)، أو يشيله لو id فاضي. الطربوش ابن للراس نفسه، فبيتحرك معاه في كل الحركات.
 * الموضع محسوب من حدود شبكة الراس: فوق الشعر بشوية، ومايل لورا سنة.
 */
export function setFez(head: THREE.Object3D | undefined, id: string | null | undefined): void {
  if (!head) return
  const old = head.getObjectByName('fez')
  if (old) head.remove(old)
  if (!id) return
  const mesh = head as THREE.Mesh
  const geo = mesh.geometry
  if (!geo) return
  if (!geo.boundingBox) geo.computeBoundingBox()
  const b = geo.boundingBox!
  const size = b.getSize(new THREE.Vector3())
  const fez = buildFez(id)
  const w = (size.x * 0.85) / (2 * FEZ_R_BOTTOM)
  fez.scale.setScalar(w)
  fez.position.set((b.min.x + b.max.x) / 2, b.max.y - size.y * 0.1, (b.min.z + b.max.z) / 2 - size.z * 0.06)
  // مايل لورا سنة زي الطربوش في اللوجو
  fez.rotation.x = -0.2
  head.add(fez)
}

// ---------- الأثر ----------
// حتت الأثر: صور شات (أمر 019)
const TEX: Record<string, () => THREE.Texture> = {
  'trail-dust': () => shopTex('bit-dust.webp'),
  'trail-stars': () => shopTex('bit-star.webp'),
  'trail-papyrus': () => shopTex('bit-papyrus.webp'),
}

interface Bit {
  s: THREE.Sprite
  life: number
  vx: number
  vy: number
  spin: number
}

/** أثر ورا المستر: حتت صغيرة بتطلع من عند رجليه وبتفضل مكانها في الشارع وتبهت */
export class Trail {
  private bits: Bit[] = []
  private mat: THREE.SpriteMaterial | null = null
  private id: string | null = null
  private acc = 0
  constructor(private scene: THREE.Scene) {}

  set(id: string | null | undefined): void {
    const next = id && TEX[id] ? id : null
    if (next === this.id) return
    this.clear()
    this.id = next
    this.mat?.dispose()
    this.mat = next ? new THREE.SpriteMaterial({ map: TEX[next](), transparent: true, depthWrite: false }) : null
  }

  clear(): void {
    for (const b of this.bits) this.scene.remove(b.s)
    this.bits = []
  }

  /** x,y,z = رجلين المستر. dz = الشارع اتحرك قد إيه (الحتت بتمشي مع الشارع). active = بيجري فعلًا */
  update(dt: number, dz: number, x: number, y: number, z: number, active: boolean): void {
    if (this.mat && active) {
      this.acc += dt * (this.id === 'trail-papyrus' ? 18 : 36)
      while (this.acc >= 1) {
        this.acc -= 1
        const s = new THREE.Sprite(this.mat.clone())
        const big = this.id === 'trail-papyrus' ? 0.3 : this.id === 'trail-stars' ? 0.26 : 0.32
        s.scale.setScalar(big * (0.7 + Math.random() * 0.6))
        s.position.set(x + (Math.random() - 0.5) * 0.6, y + 0.15 + Math.random() * 0.5, z + 0.4)
        this.scene.add(s)
        this.bits.push({
          s,
          life: 0.7,
          vx: (Math.random() - 0.5) * 0.8,
          vy: this.id === 'trail-papyrus' ? 0.6 + Math.random() * 0.6 : 0.2 + Math.random() * 0.5,
          spin: (Math.random() - 0.5) * 8,
        })
      }
    }
    for (const b of this.bits) {
      b.life -= dt
      b.s.position.x += b.vx * dt
      b.s.position.y += b.vy * dt
      b.s.position.z += dz
      b.s.material.rotation += b.spin * dt
      b.s.material.opacity = Math.max(0, Math.min(1, b.life / 0.35))
    }
    const dead = this.bits.filter((b) => b.life <= 0)
    if (dead.length) {
      for (const b of dead) {
        this.scene.remove(b.s)
        b.s.material.dispose()
      }
      this.bits = this.bits.filter((b) => b.life > 0)
    }
  }
}

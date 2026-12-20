// حاجات المحل الشكلية على المستر: الطربوش فوق راسه، والأثر ورا رجليه وهو بيجري.
// مالهاش أي دعوة بالتصادم ولا النقاط.
import * as THREE from 'three'
import { shopItem } from '../content/shop'

// ---------- الطربوش ----------
/** طربوش مقلوب (مخروط ناقص) بشرّابة سودا، والأخضر عليه نجمة دهبي */
function buildFez(id: string): THREE.Group {
  const item = shopItem(id)
  const g = new THREE.Group()
  g.name = 'fez'
  const color = new THREE.Color(item?.color ?? '#b3202c')
  const gold = id === 'fez-gold'
  const mat = new THREE.MeshLambertMaterial({ color, emissive: gold ? new THREE.Color('#5a3a00') : new THREE.Color(0) })
  // الأبعاد بوحدة «عرض الراس» = 1
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.34, 0.42, 28, 1), mat)
  body.position.y = 0.21
  g.add(body)
  // الغطا فوق أغمق شوية
  const capMat = new THREE.MeshLambertMaterial({ color: color.clone().multiplyScalar(0.8) })
  const cap = new THREE.Mesh(new THREE.CircleGeometry(0.27, 28), capMat)
  cap.rotation.x = -Math.PI / 2
  cap.position.y = 0.421
  g.add(cap)
  // الشرّابة: زر في النص وخيط نازل ورا
  const black = new THREE.MeshLambertMaterial({ color: 0x141414 })
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), black)
  knob.position.y = 0.43
  g.add(knob)
  const tassel = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.055, 0.3, 10), black)
  tassel.position.set(0, 0.29, 0.3)
  tassel.rotation.x = 0.25
  g.add(tassel)
  if (id === 'fez-green') {
    const shape = new THREE.Shape()
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 0.045 : 0.1
      const a = Math.PI / 2 + (i * Math.PI) / 5
      if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r)
      else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r)
    }
    const star = new THREE.Mesh(
      new THREE.ShapeGeometry(shape),
      new THREE.MeshBasicMaterial({ color: 0xf2c94c, side: THREE.DoubleSide }),
    )
    // على الوش اللي قدام (المستر بيبص ناحية -z)
    star.position.set(0, 0.22, -0.31)
    star.rotation.y = Math.PI
    star.rotation.x = 0.16
    g.add(star)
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
  const w = size.x * 1.08
  fez.scale.setScalar(w)
  fez.position.set((b.min.x + b.max.x) / 2, b.max.y - size.y * 0.1, (b.min.z + b.max.z) / 2 + size.z * 0.06)
  // مايل لورا سنة زي الطربوش في اللوجو
  fez.rotation.x = 0.2
  head.add(fez)
}

// ---------- الأثر ----------
function canvasTex(draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const cv = document.createElement('canvas')
  cv.width = cv.height = 64
  draw(cv.getContext('2d')!)
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}
const TEX: Record<string, () => THREE.Texture> = {
  'trail-dust': () =>
    canvasTex((c) => {
      const g = c.createRadialGradient(32, 32, 2, 32, 32, 30)
      g.addColorStop(0, 'rgba(255,236,150,1)')
      g.addColorStop(0.5, 'rgba(242,180,41,0.75)')
      g.addColorStop(1, 'rgba(242,180,41,0)')
      c.fillStyle = g
      c.fillRect(0, 0, 64, 64)
    }),
  'trail-stars': () =>
    canvasTex((c) => {
      c.fillStyle = '#ffe680'
      c.strokeStyle = '#c98a00'
      c.lineWidth = 3
      c.beginPath()
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 11 : 28
        const a = -Math.PI / 2 + (i * Math.PI) / 5
        c.lineTo(32 + Math.cos(a) * r, 33 + Math.sin(a) * r)
      }
      c.closePath()
      c.fill()
      c.stroke()
    }),
  'trail-papyrus': () =>
    canvasTex((c) => {
      c.fillStyle = '#ead9a6'
      c.strokeStyle = '#9b7a3c'
      c.lineWidth = 2
      c.fillRect(12, 6, 40, 52)
      c.strokeRect(12, 6, 40, 52)
      c.fillStyle = '#7a5a2a'
      for (let y = 16; y < 52; y += 8) c.fillRect(18, y, 22 + ((y * 7) % 9), 2)
    }),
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
    this.mat?.map?.dispose()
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
      this.acc += dt * (this.id === 'trail-papyrus' ? 10 : 36)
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

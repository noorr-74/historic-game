import * as THREE from 'three'

// شخصيات ثلاثية الأبعاد مبنية بالكود (كبسولات وكرات). تُستبدل لاحقًا بموديلات GLB
// مصنوعة من التصميمات المعتمدة، وتبقى واجهة Rig كما هي لتبقى الحركات صالحة.

export interface Rig {
  root: THREE.Group
  body: THREE.Group
  head: THREE.Group
  legL: THREE.Group
  legR: THREE.Group
  armL: THREE.Group
  armR: THREE.Group
  smile?: THREE.Object3D
  shout?: THREE.Object3D
  browL?: THREE.Object3D
  browR?: THREE.Object3D
}

const caps = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 6, 14)
const ball = new THREE.SphereGeometry(1, 20, 14)
const cube = new THREE.BoxGeometry(1, 1, 1)
const mats = new Map<number, THREE.MeshLambertMaterial>()

function mat(color: number): THREE.MeshLambertMaterial {
  let m = mats.get(color)
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color })
    mats.set(color, m)
  }
  return m
}

function mesh(
  geo: THREE.BufferGeometry,
  color: number,
  x = 0, y = 0, z = 0,
  sx = 1, sy = 1, sz = 1,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat(color))
  m.position.set(x, y, z)
  m.scale.set(sx, sy, sz)
  return m
}

const sphere = (color: number, r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) =>
  mesh(ball, color, x, y, z, r * sx, r * sy, r * sz)

function pivot(x: number, y: number, z = 0): THREE.Group {
  const g = new THREE.Group()
  g.position.set(x, y, z)
  return g
}

const SKIN = 0xc98d63
const SKIN_LIGHT = 0xd9a077
const DARK = 0x1b1412

// وجه مشترك: عينان وحاجبان وأنف وفم. الوجه ناحية -z (الشخصية تواجه -z)
function addFace(head: THREE.Group, o: { y: number; z: number; browColor: number; browLen: number; smile: boolean }) {
  const eyes: THREE.Object3D[] = []
  for (const s of [-1, 1]) {
    head.add(sphere(0xffffff, 0.05, s * 0.105, o.y + 0.04, o.z, 1, 1.1, 0.7))
    head.add(sphere(0x2a1a10, 0.028, s * 0.105, o.y + 0.04, o.z - 0.035))
    eyes.push()
  }
  const browL = mesh(cube, o.browColor, -0.105, o.y + 0.13, o.z - 0.01, o.browLen, 0.035, 0.035)
  const browR = mesh(cube, o.browColor, 0.105, o.y + 0.13, o.z - 0.01, o.browLen, 0.035, 0.035)
  head.add(browL, browR)
  head.add(sphere(SKIN_LIGHT, 0.055, 0, o.y - 0.02, o.z - 0.02, 1, 1.1, 1))
  let smile: THREE.Object3D | undefined
  if (o.smile) {
    smile = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.014, 6, 14, Math.PI), mat(0x7a2a2a))
    smile.rotation.z = Math.PI
    smile.position.set(0, o.y - 0.12, o.z + 0.005)
    head.add(smile)
  }
  const shout = sphere(0x4a1414, 0.07, 0, o.y - 0.14, o.z + 0.01, 1, 1.15, 0.5)
  shout.visible = false
  head.add(shout)
  return { browL, browR, smile, shout }
}

function addLimbs(body: THREE.Group, o: {
  hipY: number; hipX: number; shoulderY: number; shoulderX: number
  legColor: number; legR: number; legLen: number; shoeColor: number; shoeLen: number
  armColor: number; armR: number; armLen: number; handColor: number; handR: number
}) {
  const mkLeg = (x: number) => {
    const g = pivot(x, o.hipY)
    g.add(mesh(caps(o.legR, o.legLen), o.legColor, 0, -(o.legLen / 2 + o.legR) + 0.02, 0))
    g.add(mesh(cube, o.shoeColor, 0, -(o.hipY - 0.07), -0.06, o.legR * 2.1, 0.14, o.shoeLen))
    body.add(g)
    return g
  }
  const mkArm = (x: number) => {
    const g = pivot(x, o.shoulderY)
    g.add(mesh(caps(o.armR, o.armLen), o.armColor, 0, -(o.armLen / 2 + o.armR) + 0.03, 0))
    g.add(sphere(o.handColor, o.handR, 0, -(o.armLen + o.armR * 2) + 0.03, 0))
    body.add(g)
    return g
  }
  return { legL: mkLeg(-o.hipX), legR: mkLeg(o.hipX), armL: mkArm(-o.shoulderX), armR: mkArm(o.shoulderX) }
}

// ---------- المدرس (زيّ عالم القاهرة) ----------
export function buildTeacher(): Rig {
  const root = new THREE.Group()
  const body = new THREE.Group()
  root.add(body)

  // الجذع: صديري كحلي فوق قميص كريمي
  body.add(mesh(caps(0.3, 0.32), 0x1f2a52, 0, 1.28, 0, 1.15, 1, 0.78))
  body.add(mesh(cube, 0xeee3cf, 0, 1.3, -0.215, 0.26, 0.5, 0.04))
  body.add(mesh(cube, 0xeee3cf, 0, 1.68, -0.02, 0.3, 0.06, 0.26))
  // حزام أحمر وطرفه المتدلي
  const sash = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.07, 8, 24), mat(0xa3262f))
  sash.rotation.x = Math.PI / 2
  sash.position.set(0, 0.92, 0)
  sash.scale.set(1.05, 0.85, 1)
  body.add(sash)
  body.add(mesh(cube, 0xa3262f, 0.2, 0.74, -0.27, 0.13, 0.4, 0.05))
  body.add(mesh(cube, 0xd8a83a, 0.2, 0.52, -0.27, 0.13, 0.05, 0.05))

  const limbs = addLimbs(body, {
    hipY: 0.92, hipX: 0.17, shoulderY: 1.6, shoulderX: 0.43,
    legColor: 0x3a2f33, legR: 0.14, legLen: 0.5, shoeColor: 0xf1ede4, shoeLen: 0.44,
    armColor: 0xeee3cf, armR: 0.09, armLen: 0.4, handColor: SKIN, handR: 0.09,
  })
  // ساعة اليد
  limbs.armL.add(mesh(cube, 0x1a1a1a, 0, -0.5, 0, 0.2, 0.06, 0.2))

  // الرأس: شعر مجعد داكن ولحية قصيرة
  const head = pivot(0, 1.95)
  head.add(sphere(SKIN, 0.27, 0, 0, 0, 1, 1.08, 1))
  head.add(sphere(DARK, 0.285, 0, 0.1, 0.03, 1, 0.8, 1.02))
  const curls: Array<[number, number, number]> = [
    [-0.18, 0.28, -0.05], [0, 0.32, -0.1], [0.18, 0.28, -0.05],
    [-0.2, 0.26, 0.12], [0.2, 0.26, 0.12], [0, 0.3, 0.14], [0, 0.18, 0.26],
  ]
  for (const [x, y, z] of curls) head.add(sphere(DARK, 0.11, x, y, z))
  head.add(sphere(DARK, 0.22, 0, -0.14, -0.1, 1.05, 0.8, 0.8))
  head.add(sphere(DARK, 0.09, 0, -0.09, -0.27, 1.5, 0.5, 0.5))
  head.add(sphere(SKIN, 0.06, -0.27, 0, 0), sphere(SKIN, 0.06, 0.27, 0, 0))
  head.add(mesh(caps(0.09, 0.08), SKIN, 0, -0.3, 0))
  const face = addFace(head, { y: 0.0, z: -0.255, browColor: DARK, browLen: 0.11, smile: true })
  body.add(head)

  return { root, body, head, ...limbs, ...face }
}

// ---------- محمد علي ----------
export function buildAli(): Rig {
  const root = new THREE.Group()
  const body = new THREE.Group()
  root.add(body)
  const BURGUNDY = 0x8a1d2f
  const TEAL = 0x1f5a63
  const GOLD = 0xd8a83a
  const CREAM = 0xf0e4cc

  // المعطف العنابي الطويل بحواف ذهبية فوق ثوب أخضر مزرق
  const coat = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.56, 1.15, 20), mat(BURGUNDY))
  coat.position.set(0, 0.98, 0)
  coat.scale.set(1, 1, 0.8)
  body.add(coat)
  body.add(mesh(cube, TEAL, 0, 1.0, -0.375, 0.36, 1.05, 0.05))
  body.add(mesh(cube, GOLD, -0.2, 1.0, -0.385, 0.05, 1.12, 0.05), mesh(cube, GOLD, 0.2, 1.0, -0.385, 0.05, 1.12, 0.05))
  const hem = new THREE.Mesh(new THREE.CylinderGeometry(0.565, 0.575, 0.08, 20), mat(GOLD))
  hem.position.set(0, 0.44, 0)
  hem.scale.set(1, 1, 0.8)
  body.add(hem)
  body.add(sphere(BURGUNDY, 0.42, 0, 1.5, 0, 1.15, 0.5, 0.78))
  // الوشاح الأحمر بشراريب ذهبية
  const sash = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.1, 8, 28), mat(0xa3262f))
  sash.rotation.x = Math.PI / 2
  sash.position.set(0, 1.0, 0)
  sash.scale.set(1.0, 0.82, 1)
  body.add(sash)
  body.add(mesh(cube, 0xa3262f, 0.28, 0.72, -0.36, 0.2, 0.6, 0.07))
  body.add(mesh(cube, GOLD, 0.28, 0.4, -0.36, 0.2, 0.07, 0.07))

  const limbs = addLimbs(body, {
    hipY: 0.5, hipX: 0.2, shoulderY: 1.5, shoulderX: 0.56,
    legColor: TEAL, legR: 0.18, legLen: 0.2, shoeColor: 0x5b3a26, shoeLen: 0.5,
    armColor: BURGUNDY, armR: 0.13, armLen: 0.36, handColor: SKIN, handR: 0.11,
  })
  // جزمة بنية طويلة
  for (const [leg, x] of [[limbs.legL, -0.2], [limbs.legR, 0.2]] as const) {
    void x
    leg.add(mesh(caps(0.17, 0.2), 0x5b3a26, 0, -0.32, 0))
  }

  // الرأس: عمامة كريمية بعصابة حمراء ولحية بيضاء كثة وشارب
  const head = pivot(0, 1.86)
  head.add(sphere(SKIN, 0.26, 0, 0, 0, 1, 1.05, 1))
  head.add(sphere(CREAM, 0.38, 0, 0.3, 0.02, 1, 0.72, 1))
  for (const [r, y, s] of [[0.31, 0.16, 1.0], [0.27, 0.28, 0.95], [0.21, 0.4, 0.9]] as const) {
    const t = new THREE.Mesh(new THREE.TorusGeometry(r, 0.115, 10, 28), mat(CREAM))
    t.rotation.x = Math.PI / 2
    t.position.set(0, y, 0.02)
    t.scale.set(s, s, 1)
    head.add(t)
  }
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.265, 0.04, 8, 28), mat(0xa3262f))
  band.rotation.x = Math.PI / 2
  band.position.set(0, 0.1, 0.01)
  head.add(band)
  head.add(sphere(0xa3262f, 0.09, 0, 0.56, 0.02))
  // اللحية
  head.add(sphere(0xf4f1ea, 0.26, 0, -0.26, -0.1, 1.05, 1.15, 0.8))
  head.add(sphere(0xf4f1ea, 0.15, -0.19, -0.1, -0.1), sphere(0xf4f1ea, 0.15, 0.19, -0.1, -0.1))
  head.add(sphere(0xf4f1ea, 0.085, -0.08, -0.1, -0.26, 1.6, 0.7, 0.8), sphere(0xf4f1ea, 0.085, 0.08, -0.1, -0.26, 1.6, 0.7, 0.8))
  head.add(sphere(SKIN, 0.06, -0.26, 0, 0), sphere(SKIN, 0.06, 0.26, 0, 0))
  const face = addFace(head, { y: 0.0, z: -0.245, browColor: 0xe9e6df, browLen: 0.15, smile: true })
  if (face.smile) face.smile.position.y = -0.2
  face.shout.position.y = -0.19
  body.add(head)

  root.scale.setScalar(1.08)
  return { root, body, head, ...limbs, ...face }
}

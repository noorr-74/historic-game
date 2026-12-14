import * as THREE from 'three'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'

// شخصية محمّلة من Mixamo (FBX بهيكل عظمي) وملوّنة وقت التحميل بإسقاط صور التصميم المعتمدة
// (أمام وخلف) كألوان رؤوس. الخطوات: تحميل، تلوين، ثم تشغيل حركات (جري، وقوف...) بنفس الهيكل.

export interface MixamoCharacter {
  /** المجموعة الجاهزة للإضافة للمشهد؛ القدمان عند y=0 والوجه ناحية -z */
  root: THREE.Group
  mixer: THREE.AnimationMixer
  actions: Record<string, THREE.AnimationAction>
  bone(name: string): THREE.Bone | undefined
  play(name: string, fade?: number, options?: PlayOptions): void
  /** هل وصلت حركة LoopOnce إلى آخرها */
  isFinished(name: string): boolean
  /** اسم الحركة الجارية */
  current(): string
  /** دوران إضافي (أويلر بالراديان) يُطبَّق فوق الحركة على عظمة محددة كل إطار؛ null يزيله */
  pose(bone: string, euler: [number, number, number] | null): void
  update(dt: number): void
}

export interface PlayOptions {
  /** تشغيل مرة واحدة وتثبيت الإطار الأخير */
  once?: boolean
  timeScale?: number
  /** إعادة التشغيل من البداية حتى لو كانت هي الحركة الجارية */
  restart?: boolean
  startAt?: number
}

export interface MixamoOptions {
  model: string
  animations: Record<string, string>
  frontImage: string
  backImage: string
  /** الارتفاع المطلوب بوحدات اللعبة */
  height: number
  /** حركات نحذف منها ارتفاع الورك لأن اللعبة ترفع الشخصية بنفسها (مثل القفز) */
  noLift?: string[]
  /**
   * صورة وجه عالية الدقة تُلصق على مقدمة الرأس (لأن ألوان رؤوس المجسم لا تكفي لتفاصيل العينين).
   * src: قصاصة من الصورة الأمامية الأصلية، offset: موضع القصاصة داخل الصورة الأصلية بالبكسل،
   * figureBox: حدود الشخصية في الصورة الأصلية [minX, minY, maxX, maxY] (نفس التي يستخدمها الإسقاط).
   */
  face?: { src: string; offset: [number, number]; figureBox: [number, number, number, number] }
}

/** يبني لوح الوجه: قصاصة الصورة تُطابق مستطيل الرأس في المجسم بنفس تعيين الإسقاط، بحافة مموهة */
async function buildFaceDecal(
  fbx: THREE.Object3D,
  mesh: THREE.SkinnedMesh,
  face: NonNullable<MixamoOptions['face']>,
): Promise<void> {
  const head = fbx.getObjectByName('mixamorigHead')
  const geo = mesh.geometry
  const skinIndex = geo.attributes.skinIndex
  const skinWeight = geo.attributes.skinWeight
  const pos = geo.attributes.position
  if (!head || !skinIndex || !skinWeight) return
  const bones = mesh.skeleton.bones
  const headIdx = bones.findIndex((b) => b.name === 'mixamorigHead')
  geo.computeBoundingBox()
  const g = geo.boundingBox!
  const h = new THREE.Box3()
  const v = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    let best = 0
    let bestW = -1
    for (let k = 0; k < 4; k++) {
      const w = skinWeight.getComponent(i, k)
      if (w > bestW) {
        bestW = w
        best = skinIndex.getComponent(i, k)
      }
    }
    if (best === headIdx) h.expandByPoint(v.fromBufferAttribute(pos, i))
  }
  if (h.isEmpty()) return

  // مستطيل الرأس كنسب داخل الشخصية، ثم بكسلات الصورة الأصلية، ثم القصاصة
  const [fx0, fy0, fx1, fy1] = face.figureBox
  const toPx = (x: number, y: number): [number, number] => [
    fx0 + ((x - g.min.x) / (g.max.x - g.min.x)) * (fx1 - fx0),
    fy0 + (1 - (y - g.min.y) / (g.max.y - g.min.y)) * (fy1 - fy0),
  ]
  const [px0, py0] = toPx(h.min.x, h.max.y)
  const [px1, py1] = toPx(h.max.x, h.min.y)
  const img = new Image()
  img.src = face.src
  await img.decode()
  const sx = px0 - face.offset[0]
  const sy = py0 - face.offset[1]
  const sw = px1 - px0
  const sh = py1 - py0
  const W = 256
  const H = Math.round((W * sh) / sw)
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H)
  // قناع بيضاوي بحافة مموهة حتى يذوب مع ألوان الرأس المحيطة
  ctx.globalCompositeOperation = 'destination-in'
  ctx.save()
  ctx.translate(W / 2, H * 0.52)
  ctx.scale(1, H / W)
  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, W / 2)
  grad.addColorStop(0, 'rgba(0,0,0,1)')
  grad.addColorStop(0.62, 'rgba(0,0,0,1)')
  grad.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.arc(0, 0, W / 2, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4

  // التموضع: وضع الربط (bind) ثابت الآن؛ نحول مركز الواجهة إلى فراغ عظمة الرأس
  fbx.updateMatrixWorld(true)
  const size = h.getSize(new THREE.Vector3())
  const center = h.getCenter(new THREE.Vector3())
  // أمام أبرز نقطة في الرأس (طرف الأنف) بقليل حتى لا يُدفن أي جزء من اللوح داخل الوجه
  const frontLocal = new THREE.Vector3(center.x, center.y, h.max.z + 0.012)
  const world = mesh.localToWorld(frontLocal.clone())
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(size.x, size.y),
    new THREE.MeshLambertMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  )
  plane.position.copy(head.worldToLocal(world))
  // الوضع الأصلي: اللوح يواجه +z العالمي؛ نحذف دوران العظمة حتى يبقى كذلك
  plane.quaternion.copy(head.getWorldQuaternion(new THREE.Quaternion()).invert())
  head.add(plane)
}

interface FigureImage {
  sample(u: number, v: number): [number, number, number]
}

async function loadFigureImage(url: string): Promise<FigureImage> {
  const img = new Image()
  img.src = url
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(img, 0, 0)
  const { width, height } = canvas
  const data = ctx.getImageData(0, 0, width, height).data
  const px = (x: number, y: number): [number, number, number] => {
    const cx = Math.min(width - 1, Math.max(0, x))
    const cy = Math.min(height - 1, Math.max(0, y))
    const i = (cy * width + cx) * 4
    return [data[i], data[i + 1], data[i + 2]]
  }
  // الخلفية = وسيط ألوان الأركان الأربعة، وحدود الشخصية = البكسلات المختلفة عنها
  const corners = [px(2, 2), px(width - 3, 2), px(2, height - 3), px(width - 3, height - 3)]
  const bg = [0, 1, 2].map((c) => corners.map((p) => p[c]).sort((a, b) => a - b)[1])
  let minX = width
  let maxX = 0
  let minY = height
  let maxY = 0
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const p = px(x, y)
      if (Math.abs(p[0] - bg[0]) + Math.abs(p[1] - bg[1]) + Math.abs(p[2] - bg[2]) > 40) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  // المجسم لا يطابق الصورة بالبكسل عند الحواف، فنمدّ ألوان الشخصية إلى خارج حدودها
  // (بعد قضم 3 بكسلات لتفادي لون الحافة المختلط بالرمادي) كي لا يُسحب لون الخلفية
  const total = width * height
  const solid = new Uint8Array(total)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = px(x, y)
      solid[y * width + x] = Math.abs(p[0] - bg[0]) + Math.abs(p[1] - bg[1]) + Math.abs(p[2] - bg[2]) > 28 ? 1 : 0
    }
  }
  const eroded = new Uint8Array(total)
  const R = 3
  for (let y = R; y < height - R; y++) {
    for (let x = R; x < width - R; x++) {
      let ok = 1
      for (let dy = -R; dy <= R && ok; dy += R) for (let dx = -R; dx <= R; dx += R) if (!solid[(y + dy) * width + x + dx]) { ok = 0; break }
      eroded[y * width + x] = ok
    }
  }
  const filled = new Uint8ClampedArray(total * 3)
  const queue = new Int32Array(total)
  let head = 0
  let tail = 0
  const seen = new Uint8Array(total)
  for (let i = 0; i < total; i++) {
    if (eroded[i]) {
      const d = i * 4
      filled[i * 3] = data[d]
      filled[i * 3 + 1] = data[d + 1]
      filled[i * 3 + 2] = data[d + 2]
      seen[i] = 1
      queue[tail++] = i
    }
  }
  while (head < tail) {
    const i = queue[head++]
    const x = i % width
    const y = (i - x) / width
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx
      const ny = y + dy
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
      const j = ny * width + nx
      if (seen[j]) continue
      seen[j] = 1
      filled[j * 3] = filled[i * 3]
      filled[j * 3 + 1] = filled[i * 3 + 1]
      filled[j * 3 + 2] = filled[i * 3 + 2]
      queue[tail++] = j
    }
  }
  const fpx = (x: number, y: number): [number, number, number] => {
    const cx = Math.min(width - 1, Math.max(0, x))
    const cy = Math.min(height - 1, Math.max(0, y))
    const i = (cy * width + cx) * 3
    return [filled[i], filled[i + 1], filled[i + 2]]
  }
  return {
    sample(u, v) {
      const fx = minX + u * (maxX - minX)
      const fy = minY + v * (maxY - minY)
      const x0 = Math.floor(fx)
      const y0 = Math.floor(fy)
      const tx = fx - x0
      const ty = fy - y0
      const out: [number, number, number] = [0, 0, 0]
      const taps: Array<[number, number, number]> = [
        [0, 0, (1 - tx) * (1 - ty)],
        [1, 0, tx * (1 - ty)],
        [0, 1, (1 - tx) * ty],
        [1, 1, tx * ty],
      ]
      for (const [dx, dy, w] of taps) {
        const p = fpx(x0 + dx, y0 + dy)
        for (let c = 0; c < 3; c++) out[c] += p[c] * w
      }
      return out
    },
  }
}

const srgbToLinear = (c: number): number => {
  const s = c / 255
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
}

/** يلوّن شبكة بإسقاط متعامد: الأمام من الصورة الأمامية (+z) والخلف من الخلفية، والجوانب بمزج الاثنين */
function bakeColors(geo: THREE.BufferGeometry, front: FigureImage, back: FigureImage): void {
  const pos = geo.attributes.position
  if (!geo.attributes.normal) geo.computeVertexNormals()
  const nor = geo.attributes.normal
  geo.computeBoundingBox()
  const box = geo.boundingBox!
  const n = pos.count
  const colors = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    const u = (pos.getX(i) - box.min.x) / (box.max.x - box.min.x)
    const v = 1 - (pos.getY(i) - box.min.y) / (box.max.y - box.min.y)
    const cf = front.sample(u, v)
    const cb = back.sample(1 - u, v)
    const nz = nor.getZ(i)
    const wf = Math.pow(Math.max(0, nz) + 0.15, 2)
    const wb = Math.pow(Math.max(0, -nz) + 0.15, 2)
    const s = wf + wb
    for (let c = 0; c < 3; c++) colors[i * 3 + c] = srgbToLinear((cf[c] * wf + cb[c] * wb) / s)
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
}

/**
 * Mixamo يربط أجزاء من الثوب الملاصقة للذراع (جناح المعطف) بعظام الذراع، فيُشدّ الثوب كله
 * عند رفع الذراع. نسحب تأثير عظام كل ذراع عن أي رأس بعيد عن مقطعها (كتف-كوع-رسغ-يد)
 * ونعيد توزيعه على الجذع، فيتحرك الكُم مع الذراع ويبقى جسم المعطف ثابتًا.
 */
function isolateArms(root: THREE.Object3D, mesh: THREE.SkinnedMesh): void {
  root.updateMatrixWorld(true)
  const bones = mesh.skeleton.bones
  const geo = mesh.geometry
  const skinIndex = geo.attributes.skinIndex
  const skinWeight = geo.attributes.skinWeight
  const position = geo.attributes.position
  if (!skinIndex || !skinWeight) return
  const worldPos = (name: string): THREE.Vector3 | null => {
    const o = root.getObjectByName(`mixamorig${name}`)
    return o ? o.getWorldPosition(new THREE.Vector3()) : null
  }
  const spine = Math.max(0, bones.findIndex((b) => b.name === 'mixamorigSpine2'))
  const v = new THREE.Vector3()
  const closest = new THREE.Vector3()
  const line = new THREE.Line3()

  for (const side of ['Left', 'Right']) {
    const sh = worldPos(`${side}Arm`)
    const el = worldPos(`${side}ForeArm`)
    const wr = worldPos(`${side}Hand`)
    if (!sh || !el || !wr) continue
    const tip = wr.clone().add(wr.clone().sub(el).normalize().multiplyScalar(0.2))
    const segments: Array<[THREE.Vector3, THREE.Vector3, number]> = [
      [sh, el, 0.19],
      [el, wr, 0.15],
      [wr, tip, 0.14],
    ]
    const armBones = new Set<number>()
    bones.forEach((b, i) => {
      const n = b.name.replace('mixamorig', '')
      if (n === `${side}Arm` || n === `${side}ForeArm` || n.startsWith(`${side}Hand`)) armBones.add(i)
    })
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i)
      mesh.localToWorld(v)
      let near = Infinity
      for (const [a, b, r] of segments) {
        line.set(a, b)
        line.closestPointToPoint(v, true, closest)
        near = Math.min(near, closest.distanceTo(v) / r)
      }
      if (near <= 1) continue
      let kept = 0
      const w = [0, 0, 0, 0]
      const idx = [0, 0, 0, 0]
      for (let k = 0; k < 4; k++) {
        idx[k] = skinIndex.getComponent(i, k)
        w[k] = skinWeight.getComponent(i, k)
        if (armBones.has(idx[k])) w[k] = 0
        kept += w[k]
      }
      if (kept < 1e-5) {
        idx[0] = spine
        w[0] = 1
        kept = 1
        w[1] = w[2] = w[3] = 0
      }
      for (let k = 0; k < 4; k++) {
        skinIndex.setComponent(i, k, idx[k])
        skinWeight.setComponent(i, k, w[k] / kept)
      }
    }
  }
  skinIndex.needsUpdate = true
  skinWeight.needsUpdate = true
}

interface PackedClip {
  name: string
  duration: number
  times: number[]
  tracks: Array<{ n: string; q: boolean; v: number[] }>
}

/** حركة من JSON المضغوط (src/dev/convert.ts) أو من FBX مباشرة */
async function loadClip(loader: FBXLoader, url: string): Promise<THREE.AnimationClip | null> {
  if (!url.endsWith('.json')) return (await loader.loadAsync(url)).animations[0] ?? null
  const j = (await (await fetch(url)).json()) as PackedClip
  const tracks = j.tracks.map((t) =>
    t.q ? new THREE.QuaternionKeyframeTrack(t.n, j.times, t.v) : new THREE.VectorKeyframeTrack(t.n, j.times, t.v),
  )
  return new THREE.AnimationClip(j.name, j.duration, tracks)
}

// حركات مقصوصة من مقاطع طويلة؛ تتكرر ذهابًا وإيابًا (ping-pong) فلا تظهر قفزة عند الإعادة
const PINGPONG = new Set(['idle', 'angry', 'ali-angry'])

export async function loadMixamoCharacter(opts: MixamoOptions): Promise<MixamoCharacter> {
  const loader = new FBXLoader()
  const [fbx, front, back] = await Promise.all([
    loader.loadAsync(opts.model),
    loadFigureImage(opts.frontImage),
    loadFigureImage(opts.backImage),
  ])

  const meshes: THREE.SkinnedMesh[] = []
  fbx.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh)
  })
  for (const m of meshes) {
    isolateArms(fbx, m)
    bakeColors(m.geometry, front, back)
    // الوجهان: الشبكة المتولدة رقيقة عند حواف المعطف فنملأ الفتحات الظاهرة من الخلف
    m.material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })
    m.frustumCulled = false
  }

  if (opts.face && meshes.length) {
    try {
      await buildFaceDecal(fbx, meshes[0], opts.face)
    } catch (e) {
      console.warn('face decal failed, keeping vertex colours', e)
    }
  }

  // القياس: نضبط الارتفاع حسب موضع عظمتي الورك والقدم ورأس الشبكة، والقدمان على الأرض
  fbx.updateMatrixWorld(true)
  const hips = fbx.getObjectByName('mixamorigHips')!
  const hipsY = hips.getWorldPosition(new THREE.Vector3()).y
  const box = new THREE.Box3().setFromObject(fbx)
  // الشبكة مركّزة عند الأصل في ملف Mixamo؛ ارتفاعها = max - min
  const meshBox = new THREE.Box3()
  for (const m of meshes) {
    m.geometry.computeBoundingBox()
    meshBox.union(m.geometry.boundingBox!)
  }
  const modelHeight = meshBox.max.y - meshBox.min.y
  const scale = opts.height / modelHeight
  void box
  void hipsY

  const wrapper = new THREE.Group()
  const inner = new THREE.Group()
  inner.add(fbx)
  inner.scale.setScalar(scale)
  // الموديل يواجه +z، واللعبة تتجه نحو -z
  inner.rotation.y = Math.PI
  wrapper.add(inner)

  const mixer = new THREE.AnimationMixer(fbx)
  const actions: Record<string, THREE.AnimationAction> = {}
  const entries = Object.entries(opts.animations)
  const clips = await Promise.all(entries.map(([, url]) => loadClip(loader, url)))
  entries.forEach(([name], i) => {
    const clip = clips[i]
    if (!clip) return
    clip.name = name
    // نثبّت الورك أفقيًا (x وz) عند أول إطار ونترك الارتفاع: اللعبة هي التي تحرك العالم،
    // فالشخصية يجب أن تبقى في مكانها حتى لو كان ملف Mixamo بلا خيار In Place
    const hips = clip.tracks.find((t) => t.name === 'mixamorigHips.position')
    if (hips) {
      const v = hips.values
      const x0 = v[0]
      const z0 = v[2]
      const y0 = v[1]
      const flat = opts.noLift?.includes(name) ?? false
      for (let k = 0; k < v.length; k += 3) {
        // تثبيت (وليس طرح): كل الإطارات تأخذ موضع أول إطار أفقيًا فلا يتقدم الجسم
        v[k] = x0
        v[k + 2] = z0
        // الارتفاع الذي تصنعه اللعبة نفسها (القفز) لا نضيفه مرتين: نُبقي الانخفاض فقط
        if (flat) v[k + 1] = y0 + Math.min(0, v[k + 1] - y0)
      }
    }
    actions[name] = mixer.clipAction(clip)
  })

  let current: THREE.AnimationAction | null = null
  const poses = new Map<string, THREE.Quaternion>()
  const tmp = new THREE.Euler()
  const character: MixamoCharacter = {
    root: wrapper,
    mixer,
    actions,
    bone: (name) => fbx.getObjectByName(`mixamorig${name}`) as THREE.Bone | undefined,
    play(name, fade = 0.2, options) {
      const next = actions[name]
      if (!next || (next === current && !options?.restart)) return
      next.reset()
      if (options?.once) {
        next.setLoop(THREE.LoopOnce, 1)
        next.clampWhenFinished = true
      } else {
        next.setLoop(PINGPONG.has(name) ? THREE.LoopPingPong : THREE.LoopRepeat, Infinity)
        next.clampWhenFinished = false
      }
      next.timeScale = options?.timeScale ?? 1
      if (options?.startAt) next.time = options.startAt
      next.play()
      if (current && current !== next) current.crossFadeTo(next, fade, false)
      next.enabled = true
      current = next
    },
    isFinished(name) {
      const a = actions[name]
      return !!a && a.time >= a.getClip().duration - 1e-3
    },
    current: () => current?.getClip().name ?? '',
    pose(bone, euler) {
      if (!euler) poses.delete(bone)
      else poses.set(bone, new THREE.Quaternion().setFromEuler(tmp.set(euler[0], euler[1], euler[2])))
    },
    update(dt) {
      mixer.update(dt)
      for (const [name, q] of poses) {
        const b = fbx.getObjectByName(`mixamorig${name}`)
        if (b) b.quaternion.multiply(q)
      }
    },
  }
  return character
}

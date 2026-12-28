import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { withRetry } from './retry'
import { unpackCharacter } from './characterPack'
import { compactCharacter } from './compact'
import { texUrl, track } from './graphics'

// كل ملفات الشخصية بتبدأ تتحمّل مع بعض من أول لحظة، بدل ما الرأس تستنى الجسم والصور تستنى الرأس.
// كل خطوة بعد كده بتاخد ملفها الجاهز (أو بتحمّله لو ما كانش بدأ).
const early = new Map<string, Promise<unknown>>()
function begin(url: string, load: () => Promise<unknown>): void {
  if (early.has(url)) return
  const p = withRetry(load)
  p.catch(() => undefined) // الخطأ بيتعامل معاه اللي هياخد الملف
  early.set(url, p)
}
function take<T>(url: string, load: () => Promise<T>): Promise<T> {
  const p = early.get(url) as Promise<T> | undefined
  early.delete(url)
  return p ?? withRetry(load)
}
const loadGltf = (url: string) => () => new GLTFLoader().loadAsync(url)
const loadTexture = (url: string) => async (): Promise<THREE.Texture> => {
  const file = texUrl(url)
  return track(await new THREE.TextureLoader().loadAsync(file), file)
}
/** جسم الشخصية: الصيغة الخفيفة (.bin) في اللعبة، أو FBX في أدوات التطوير */
const loadBody = (url: string) => async (): Promise<THREE.Group> => {
  if (/\.fbx$/i.test(url)) return (await fbxLoader()).loadAsync(url)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  return unpackCharacter(await res.arrayBuffer())
}

// شخصية محمّلة من Mixamo (FBX بهيكل عظمي) وملوّنة وقت التحميل بإسقاط صور التصميم المعتمدة
// (أمام وخلف) كألوان رؤوس. الخطوات: تحميل، تلوين، ثم تشغيل حركات (جري، وقوف...) بنفس الهيكل.

export interface MixamoCharacter {
  /** المجموعة الجاهزة للإضافة للمشهد؛ القدمان عند y=0 والوجه ناحية -z */
  root: THREE.Group
  /** أجزاء ما اتحمّلتش (الرأس، اليدين...) واتعوّضت بشكل أبسط؛ فاضية = الشخصية كاملة */
  missing: string[]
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
  /** نسيج مخبوز بخرائط UV (يتطلب FBX بالـUV): يلغي ألوان الرؤوس وإسقاط الجسم */
  uvTexture?: string
  /** صورتا جسم عاليتا الدقة (أمام/خلف) تُسقطان كنسيج بدل ألوان الرؤوس */
  body?: { front: string; back: string; feet: number; scaleH: number; aspect: number }
  /** يد مفصّلة (يمنى) تحل محل كتلتي اليدين؛ تُعكس لليسرى */
  hands?: { model: string; front: string; back: string; reachScale?: number }
  /** رأس منفصل عالي الدقة يحل محل رأس الجسم (له الأولوية على face) */
  head?: {
    model: string
    front: string
    back: string
    left: string
    right: string
    /** تعديل المقاس (نسبة) والإزاحة كنسبة من ارتفاع الرأس القديم */
    scale?: number
    offset?: [number, number, number]
    /** نسبة من ارتفاع الرأس القديم فوق قاعدته يبدأ منها إخفاء مثلثاته (افتراضيًا 0.1) */
    hideFrom?: number
  }
  face?: { src: string; offset: [number, number]; figureBox: [number, number, number, number] }
}

/**
 * يرسم صورة الوجه على سطح الرأس نفسه: ننسخ مثلثات مقدمة الرأس إلى شبكة جلد (SkinnedMesh) فوق الأصلية
 * بنفس الهيكل العظمي والأوزان، ونعطيها إحداثيات نسيج بالإسقاط الأمامي المتعامد (نفس تعيين التلوين)،
 * وشفافية لكل رأس تتلاشى عند حافة الوجه وعند الانحناء الجانبي. فتتحرك مع الرأس وتتظلل كباقي الجسم
 * وتتبع تضاريس الوجه (الأنف والعينان)، بلا لوح مسطح عائم.
 */
async function buildFaceDecal(
  fbx: THREE.Object3D,
  mesh: THREE.SkinnedMesh,
  face: NonNullable<MixamoOptions['face']>,
): Promise<void> {
  const geo = mesh.geometry
  const skinIndex = geo.attributes.skinIndex
  const skinWeight = geo.attributes.skinWeight
  const pos = geo.attributes.position
  if (!skinIndex || !skinWeight || !mesh.parent) return
  if (!geo.attributes.normal) geo.computeVertexNormals()
  const nor = geo.attributes.normal
  const bones = mesh.skeleton.bones
  const headIdx = bones.findIndex((b) => b.name === 'mixamorigHead')
  geo.computeBoundingBox()
  const g = geo.boundingBox!

  // وزن عظمة الرأس لكل رأس، ومستطيل الرأس من الرؤوس التي يغلب عليها وزن الرأس
  const headWeight = new Float32Array(pos.count)
  const h = new THREE.Box3()
  const v = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    let w = 0
    for (let k = 0; k < 4; k++) if (skinIndex.getComponent(i, k) === headIdx) w += skinWeight.getComponent(i, k)
    headWeight[i] = w
    if (w > 0.5) h.expandByPoint(v.fromBufferAttribute(pos, i))
  }
  if (h.isEmpty()) return
  const size = h.getSize(new THREE.Vector3())

  // قصاصة الصورة الأصلية المقابلة لمستطيل الرأس (نفس تعيين الإسقاط الذي لوّن الجسم)
  const [fx0, fy0, fx1, fy1] = face.figureBox
  const toPx = (x: number, y: number): [number, number] => [
    fx0 + ((x - g.min.x) / (g.max.x - g.min.x)) * (fx1 - fx0),
    fy0 + (1 - (y - g.min.y) / (g.max.y - g.min.y)) * (fy1 - fy0),
  ]
  const [px0, py0] = toPx(h.min.x, h.max.y)
  const [px1, py1] = toPx(h.max.x, h.min.y)
  const img = await loadImage(face.src)
  const sw = px1 - px0
  const sh = py1 - py0
  const W = 512
  const H = Math.round((W * sh) / sw)
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  canvas.getContext('2d')!.drawImage(img, px0 - face.offset[0], py0 - face.offset[1], sw, sh, 0, 0, W, H)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4

  const smooth = (a: number, b: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)
  }
  // شفافية الرأس: تتلاشى نحو حافة بيضاوية تحيط بالوجه، وكلما مال السطح بعيدًا عن الكاميرا الأمامية
  const alphaOf = (i: number): number => {
    const u = (pos.getX(i) - h.min.x) / size.x
    const vi = 1 - (pos.getY(i) - h.min.y) / size.y
    const r = Math.hypot((u - 0.5) / 0.47, (vi - 0.54) / 0.5)
    return (1 - smooth(0.72, 1.0, r)) * smooth(0.12, 0.6, nor.getZ(i)) * smooth(0.2, 0.6, headWeight[i])
  }

  const index = geo.index
  const tris = (index ? index.count : pos.count) / 3
  const P: number[] = []
  const N: number[] = []
  const SI: number[] = []
  const SW: number[] = []
  const UV: number[] = []
  const C: number[] = []
  // اتجاهات السطح في الشبكة الأصلية مقسومة عند كل مثلث (flat)؛ نوحّدها عند النقاط المتطابقة في الموضع
  // حتى يظهر الوجه ناعم التظليل بلا خطوط المثلثات، ولا نُزيح المثلثات (الإزاحة المستقلة تفتح شقوقًا بينها)
  const keyOf = (i: number): string =>
    `${Math.round(pos.getX(i) * 4000)},${Math.round(pos.getY(i) * 4000)},${Math.round(pos.getZ(i) * 4000)}`
  const smoothN = new Map<string, [number, number, number]>()
  for (let i = 0; i < pos.count; i++) {
    if (headWeight[i] < 0.2) continue
    const k = keyOf(i)
    const s = smoothN.get(k) ?? [0, 0, 0]
    s[0] += nor.getX(i)
    s[1] += nor.getY(i)
    s[2] += nor.getZ(i)
    smoothN.set(k, s)
  }
  const push = (i: number): void => {
    const s = smoothN.get(keyOf(i)) ?? [nor.getX(i), nor.getY(i), nor.getZ(i)]
    const len = Math.hypot(s[0], s[1], s[2]) || 1
    P.push(pos.getX(i), pos.getY(i), pos.getZ(i))
    N.push(s[0] / len, s[1] / len, s[2] / len)
    for (let k = 0; k < 4; k++) {
      SI.push(skinIndex.getComponent(i, k))
      SW.push(skinWeight.getComponent(i, k))
    }
    UV.push((pos.getX(i) - h.min.x) / size.x, (pos.getY(i) - h.min.y) / size.y)
    C.push(1, 1, 1, alphaOf(i))
  }
  for (let t = 0; t < tris; t++) {
    const ids = index
      ? [index.getX(t * 3), index.getX(t * 3 + 1), index.getX(t * 3 + 2)]
      : [t * 3, t * 3 + 1, t * 3 + 2]
    if (ids.every((i) => alphaOf(i) < 0.02)) continue
    ids.forEach(push)
  }
  if (!P.length) return

  const g2 = new THREE.BufferGeometry()
  g2.setAttribute('position', new THREE.Float32BufferAttribute(P, 3))
  g2.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3))
  g2.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4))
  g2.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4))
  g2.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2))
  g2.setAttribute('color', new THREE.Float32BufferAttribute(C, 4))
  const overlay = new THREE.SkinnedMesh(
    g2,
    new THREE.MeshLambertMaterial({
      map: tex,
      vertexColors: true,
      // معتمة مع تلاشي الحواف بتغطية جزئية (MSAA)؛ الشفافية العادية تُظهر خطوط تراكب بين المثلثات
      alphaToCoverage: true,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
  )
  overlay.name = 'face-overlay'
  overlay.frustumCulled = false
  mesh.parent.add(overlay)
  overlay.bindMode = mesh.bindMode
  overlay.bind(mesh.skeleton, mesh.bindMatrix)
  fbx.updateMatrixWorld(true)
}

/**
 * يستبدل رأس الجسم المتولد برأس منفصل عالي الدقة (GLB) مولّد من صور الرأس الأربع، ويثبّته على عظمة الرأس.
 * اللون: إسقاط متعامد للصور الأربع (أمام/خلف/يمين/يسار) داخل الـshader بوزن اتجاه السطح،
 * بنفس مقياس الصور (الرأس بارتفاع 1362 من 1536 بكسل، يبدأ من الصف 12، والمركز في منتصف الصورة).
 */
async function attachHead(
  fbx: THREE.Object3D,
  mesh: THREE.SkinnedMesh,
  head: NonNullable<MixamoOptions['head']>,
): Promise<void> {
  const geo = mesh.geometry
  const skinIndex = geo.attributes.skinIndex
  const skinWeight = geo.attributes.skinWeight
  const pos = geo.attributes.position
  const headBone = mesh.skeleton.bones.find((b) => b.name === 'mixamorigHead')
  if (!skinIndex || !skinWeight || !headBone || !mesh.parent) return
  const headIdx = mesh.skeleton.bones.indexOf(headBone)

  const hw = new Float32Array(pos.count)
  const old = new THREE.Box3()
  const v = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    let w = 0
    for (let k = 0; k < 4; k++) if (skinIndex.getComponent(i, k) === headIdx) w += skinWeight.getComponent(i, k)
    hw[i] = w
    if (w > 0.5) old.expandByPoint(v.fromBufferAttribute(pos, i))
  }
  if (old.isEmpty()) return

  const gltf = await take(head.model, loadGltf(head.model))
  let src: THREE.Mesh | undefined
  gltf.scene.traverse((o) => {
    if (!src && (o as THREE.Mesh).isMesh) src = o as THREE.Mesh
  })
  if (!src) return
  // نلحم الرؤوس المتطابقة ونعيد حساب الاتجاهات: الشقوق والاتجاهات المنقسمة تظهر كخطوط بيضاء رفيعة على الوجه
  const raw = src.geometry.clone()
  raw.deleteAttribute('color')
  raw.deleteAttribute('normal')
  raw.deleteAttribute('uv')
  const g = mergeVertices(raw, 1e-3)
  // نحذف المثلثات الرفيعة الطويلة (شظايا الشبكة المتولدة): تظهر كخطوط بيضاء ناتئة على الوجه
  {
    const gp = g.attributes.position
    const gi = g.index!
    const keepIdx: number[] = []
    const A = new THREE.Vector3()
    const B = new THREE.Vector3()
    const C = new THREE.Vector3()
    for (let t = 0; t < gi.count; t += 3) {
      A.fromBufferAttribute(gp, gi.getX(t))
      B.fromBufferAttribute(gp, gi.getX(t + 1))
      C.fromBufferAttribute(gp, gi.getX(t + 2))
      const L = Math.max(A.distanceTo(B), B.distanceTo(C), C.distanceTo(A))
      const area = B.clone().sub(A).cross(C.clone().sub(A)).length() / 2
      if (L > 0.09 && area / (L * L) < 0.012) continue
      keepIdx.push(gi.getX(t), gi.getX(t + 1), gi.getX(t + 2))
    }
    g.setIndex(keepIdx)
  }
  g.computeVertexNormals()
  g.computeBoundingBox()
  const gb = g.boundingBox!
  const gs = gb.getSize(new THREE.Vector3())
  const gc = gb.getCenter(new THREE.Vector3())

  const load = async (url: string): Promise<THREE.Texture> => {
    const t = await take(url, loadTexture(url))
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 4
    return t
  }
  const [tF, tB, tL, tR] = await Promise.all([load(head.front), load(head.back), load(head.left), load(head.right)])

  const px = 1362 / gs.y // بكسل الصورة (من 1536) لكل وحدة مجسم
  const k = px / 1536
  const uniforms = {
    tF: { value: tF },
    tB: { value: tB },
    tL: { value: tL },
    tR: { value: tR },
    uC: { value: new THREE.Vector3(gc.x, gb.max.y, gc.z) },
    uC3: { value: new THREE.Vector3(gc.x, gc.y - gs.y * 0.08, gc.z) },
    uK: { value: k },
  }
  // الوجهان: الشبكة المتولدة فيها شقوق رفيعة تظهر الخلفية منها كخطوط فاتحة، فنرى باطن الجلد بدلها
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide })
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHP;\nvarying vec3 vHN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHP = position;\nvHN = normal;')
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vHP;
varying vec3 vHN;
uniform sampler2D tF; uniform sampler2D tB; uniform sampler2D tL; uniform sampler2D tR;
uniform vec3 uC; uniform vec3 uC3; uniform float uK;`,
      )
      .replace(
        '#include <map_fragment>',
        `{
  // اتجاه الإسقاط: مزيج من اتجاه السطح والاتجاه الشعاعي من مركز الرأس؛ اتجاهات الشبكة المتولدة مضطربة عند الطيات
  vec3 n = normalize(0.35 * normalize(vHN) + 0.65 * normalize(vHP - uC3));
  float vy = 1.0 - (12.0 / 1536.0 + (uC.y - vHP.y) * uK);
  float dx = (vHP.x - uC.x) * uK;
  float dz = (vHP.z - uC.z) * uK;
  vec3 cf = texture2D(tF, vec2(0.5 + dx, vy)).rgb;
  vec3 cb = texture2D(tB, vec2(0.5 - dx, vy)).rgb;
  vec3 cl = texture2D(tL, vec2(0.5 - dz, vy)).rgb;
  vec3 cr = texture2D(tR, vec2(0.5 + dz, vy)).rgb;
  float wf = pow(max(n.z, 0.0), 4.0);
  float wb = pow(max(-n.z, 0.0), 4.0);
  float wl = pow(max(n.x, 0.0), 4.0);
  float wr = pow(max(-n.x, 0.0), 4.0);
  // العينات التي تقع على خلفية الصورة الرمادية (#E6E6E6) لا تُحتسب (الأسطح العلوية والحواف الحادة)
  vec3 bg = vec3(0.791);
  wf *= smoothstep(0.04, 0.14, distance(cf, bg));
  wb *= smoothstep(0.04, 0.14, distance(cb, bg));
  wb *= 1.0 - smoothstep(0.45, 0.6, min(cb.r, min(cb.g, cb.b)));
  wl *= smoothstep(0.04, 0.14, distance(cl, bg));
  wl *= 1.0 - smoothstep(0.45, 0.6, min(cl.r, min(cl.g, cl.b)));
  wr *= smoothstep(0.04, 0.14, distance(cr, bg));
  wr *= 1.0 - smoothstep(0.45, 0.6, min(cr.r, min(cr.g, cr.b)));
  float ws = wf + wb + wl + wr;
  vec3 mixed = (cf * wf + cb * wb + cl * wl + cr * wr) / max(ws, 1e-4);
  diffuseColor.rgb *= mix(vec3(0.045, 0.03, 0.028), mixed, smoothstep(0.0005, 0.02, ws));
}`,
      )
  }
  const headMesh = new THREE.Mesh(g, mat)
  headMesh.name = 'head-hd'
  headMesh.frustumCulled = false

  // المقاس والموضع: عرض الرأس الجديد = عرض القديم، والقمة عند قمة القديم، والمركز أفقيًا
  const oc = old.getCenter(new THREE.Vector3())
  const os = old.getSize(new THREE.Vector3())
  const s = (os.x / gs.x) * (head.scale ?? 1.12)
  headMesh.scale.setScalar(s)
  headMesh.position.set(
    oc.x - gc.x * s + (head.offset?.[0] ?? 0) * os.y,
    old.max.y - gb.max.y * s + (head.offset?.[1] ?? -0.05) * os.y,
    oc.z - gc.z * s + (head.offset?.[2] ?? 0) * os.y,
  )
  headMesh.updateMatrix()
  headMesh.matrix.premultiply(mesh.matrix)
  headMesh.matrix.decompose(headMesh.position, headMesh.quaternion, headMesh.scale)
  mesh.parent.add(headMesh)
  fbx.updateMatrixWorld(true)
  headBone.attach(headMesh)

  // نخفي مثلثات الرأس القديمة (كلها بوزن رأس عالٍ)
  const index = geo.index
  const hideFrom = head.hideFrom ?? -0.05
  const total = index ? index.count : pos.count
  const at = (n: number): number => (index ? index.getX(n) : n)
  const keep: number[] = []
  for (let t = 0; t < total; t += 3) {
    const a = at(t)
    const b = at(t + 1)
    const c = at(t + 2)
    // كل ما فوق قاعدة الرأس القديم (بالموضع، فبعض مثلثات الوجه أوزانها موزعة على الرقبة)
    const inHead = [a, b, c].some(
      (i) => pos.getY(i) > old.min.y + os.y * hideFrom && Math.abs(pos.getX(i) - oc.x) < os.x * 0.75,
    )
    if (inHead) continue
    keep.push(a, b, c)
  }
  geo.setIndex(keep) // الشبكة الأصلية بلا فهرس أحيانًا؛ نعطيها فهرسًا بالمثلثات المتبقية فقط
}

/**
 * يستبدل كتلتي اليدين في شبكة الجسم بمجسم يد مفصّل (GLB مولّد من صورتي كف وظهر اليد)، ويثبّته على عظمة كل رسغ.
 * اليد المولّدة يمنى (الإبهام على +x، الأصابع +y، الكف +z)؛ اليسرى نسخة معكوسة. التلوين: إسقاط الكف من +z والظهر من -z.
 */
async function attachHands(
  fbx: THREE.Object3D,
  mesh: THREE.SkinnedMesh,
  hands: NonNullable<MixamoOptions['hands']>,
): Promise<void> {
  const geo = mesh.geometry
  const si = geo.attributes.skinIndex
  const sw = geo.attributes.skinWeight
  const pos = geo.attributes.position
  if (!si || !sw || !mesh.parent) return
  const bones = mesh.skeleton.bones

  const gltf = await take(hands.model, loadGltf(hands.model))
  let src: THREE.Mesh | undefined
  gltf.scene.traverse((o) => {
    if (!src && (o as THREE.Mesh).isMesh) src = o as THREE.Mesh
  })
  if (!src) return
  const raw = src.geometry.clone()
  raw.deleteAttribute('color')
  raw.deleteAttribute('normal')
  raw.deleteAttribute('uv')
  const g = mergeVertices(raw, 1e-3)
  g.computeVertexNormals()
  g.computeBoundingBox()
  const gb = g.boundingBox!
  const gs = gb.getSize(new THREE.Vector3())
  const gc = gb.getCenter(new THREE.Vector3())

  const load = async (url: string): Promise<THREE.Texture> => {
    const t = await take(url, loadTexture(url))
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 4
    return t
  }
  const [tF, tB] = await Promise.all([load(hands.front), load(hands.back)])
  const sc = 0.9355 / gs.y // وحدات الصورة (0..1) لكل وحدة مجسم؛ اليد تشغل 1437 من 1536 بكسل ارتفاعًا
  const uniforms = {
    hF: { value: tF },
    hB: { value: tB },
    hC: { value: new THREE.Vector3(gc.x, gb.max.y, sc) },
    hBand: { value: gb.min.y + 0.8 },
  }
  // اليسرى بلا سوار (المرجع: ساعة على المعصم الأيمن فقط)
  const makeMat = (noBand: boolean): THREE.MeshLambertMaterial => {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide })
  mat.customProgramCacheKey = () => (noBand ? 'hand-noband' : 'hand-band')
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms)
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n#define NO_BAND ' + (noBand ? '1' : '0'))
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHP;\nvarying vec3 vHN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHP = position;\nvHN = normal;')
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vHP;\nvarying vec3 vHN;\nuniform sampler2D hF; uniform sampler2D hB; uniform vec3 hC; uniform float hBand;',
      )
      .replace(
        '#include <map_fragment>',
        `{
  float dx = (vHP.x - hC.x) * hC.z;
  float vy = 1.0 - (0.03125 + (hC.y - vHP.y) * hC.z);
  vec3 cf = texture2D(hF, vec2(0.5 + dx, vy)).rgb;
  vec3 cb = texture2D(hB, vec2(0.5 - dx, vy)).rgb;
  float wf = smoothstep(-0.25, 0.25, vHN.z);
  vec3 hc = mix(cb, cf, wf);
  // خارج صورة اليد (الخلفية الرمادية): لون جلد بديل
  hc = mix(vec3(0.62, 0.32, 0.17), hc, smoothstep(0.22, 0.4, distance(hc, vec3(0.791))));
  #if NO_BAND
  if (vHP.y < hBand) hc = texture2D(hF, vec2(0.5, 0.4)).rgb;
  #endif
  diffuseColor.rgb *= hc * 0.93;
}`,
      )
  }
  return mat
  }
  const matRight = makeMat(false)
  const matLeft = makeMat(true)

  fbx.updateMatrixWorld(true)
  const total = geo.index ? geo.index.count : pos.count
  const at = (n: number): number => (geo.index ? geo.index.getX(n) : n)
  const hidden = new Uint8Array(total / 3)
  const zAxis = new THREE.Vector3(0, 0, 1)
  for (const side of ['Right', 'Left'] as const) {
    const hand = bones.find((b) => b.name === `mixamorig${side}Hand`)
    const fore = bones.find((b) => b.name === `mixamorig${side}ForeArm`)
    if (!hand || !fore) continue
    const wrist = hand.getWorldPosition(new THREE.Vector3())
    // الهيكل بلا أصابع: اتجاه اليد = امتداد الساعد (من الكوع إلى الرسغ)
    const f = wrist.clone().sub(fore.getWorldPosition(new THREE.Vector3())).normalize()
    const t = zAxis.clone().addScaledVector(f, -zAxis.dot(f)).normalize()
    const nrm = new THREE.Vector3().crossVectors(t, f).multiplyScalar(side === 'Right' ? 1 : -1)

    // طول اليد القديمة من الرسغ إلى أبعد رأس بوزن يد، لضبط مقاس الجديدة
    const isHand = bones.map((b) => b.name.startsWith(`mixamorig${side}Hand`))
    const hw = new Float32Array(pos.count)
    let reach = 0
    const v = new THREE.Vector3()
    for (let i = 0; i < pos.count; i++) {
      let w = 0
      for (let k = 0; k < 4; k++) if (isHand[si.getComponent(i, k)]) w += sw.getComponent(i, k)
      hw[i] = w
      if (w > 0.5) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).sub(wrist)
        reach = Math.max(reach, v.dot(f))
      }
    }
    if (reach <= 0) continue
    for (let t3 = 0; t3 < total; t3 += 3) {
      if (hw[at(t3)] > 0.5 && hw[at(t3 + 1)] > 0.5 && hw[at(t3 + 2)] > 0.5) hidden[t3 / 3] = 1
    }

    const tip = 1.64 * (hands.reachScale ?? 1) // طول اليد من السوار إلى أطراف الأصابع بوحدة المجسم
    const s = reach / tip
    const bandY = gb.min.y + 0.33 // مركز السوار تقريبًا
    const basis = new THREE.Matrix4().makeBasis(t, f, nrm)
    const m = new THREE.Mesh(g, side === 'Right' ? matRight : matLeft)
    m.name = `hand-${side}`
    m.frustumCulled = false
    m.matrixAutoUpdate = false
    const toWrist = new THREE.Matrix4().makeTranslation(wrist.x, wrist.y, wrist.z)
    const local = new THREE.Matrix4()
      .makeScale(s, s, s)
      .premultiply(basis)
      .premultiply(toWrist)
      .multiply(new THREE.Matrix4().makeTranslation(-gc.x, -bandY, -gc.z))
    m.matrix.copy(local)
    m.matrix.premultiply(new THREE.Matrix4().copy(mesh.matrixWorld).invert()).premultiply(mesh.matrix)
    mesh.parent.add(m)
    m.matrix.decompose(m.position, m.quaternion, m.scale)
    m.matrixAutoUpdate = true
    fbx.updateMatrixWorld(true)
    hand.attach(m)
  }
  const keep: number[] = []
  for (let t3 = 0; t3 < total; t3 += 3) {
    if (hidden[t3 / 3]) continue
    keep.push(at(t3), at(t3 + 1), at(t3 + 2))
  }
  geo.setIndex(keep)
}

interface FigureImage {
  sample(u: number, v: number): [number, number, number]
}

const loadImage = (url: string): Promise<HTMLImageElement | ImageBitmap> =>
  withRetry(async () => {
    const img = new Image()
    img.src = url
    await img.decode()
    if (img.naturalWidth > 0) return img
    // حصلت على أندرويد: المتصفح قال الصورة جاهزة ومقاسها صفر. نجيب الملف نفسه ونفكّه بطريقة تانية
    const res = await fetch(url, { cache: 'reload' })
    if (!res.ok) throw new Error(`${res.status} ${url}`)
    return createImageBitmap(await res.blob())
  })

async function loadFigureImage(url: string): Promise<FigureImage> {
  const img = await loadImage(url)
  const canvas = document.createElement('canvas')
  canvas.width = img instanceof HTMLImageElement ? img.naturalWidth : img.width
  canvas.height = img instanceof HTMLImageElement ? img.naturalHeight : img.height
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
 * ألوان الجسم بدقة النسيج: نسقط صورتي الجسم (أمام وخلف) عالية الدقة داخل الـshader بدل ألوان الرؤوس.
 * الذراعان واليدان والجوانب (حيث لا تتطابق الوضعية بين الصور) تبقى بألوان الرؤوس المحسوبة سابقًا.
 * feet: صف القدمين في الصورة (نسبة من الارتفاع)، scaleH: ارتفاع الشبكة كنسبة من ارتفاع الصورة، aspect: عرض/ارتفاع الصورة.
 */
async function applyBodyTexture(
  mesh: THREE.SkinnedMesh,
  body: NonNullable<MixamoOptions['body']>,
): Promise<void> {
  const geo = mesh.geometry
  const si = geo.attributes.skinIndex
  const sw = geo.attributes.skinWeight
  const pos = geo.attributes.position
  if (!si || !sw) return
  const bones = mesh.skeleton.bones
  const isArm = bones.map((b) => /(Arm|Hand|Shoulder)/.test(b.name))
  const arm = new Float32Array(pos.count)
  for (let i = 0; i < pos.count; i++) {
    let w = 0
    for (let k = 0; k < 4; k++) if (isArm[si.getComponent(i, k)]) w += sw.getComponent(i, k)
    arm[i] = Math.min(1, w)
  }
  geo.setAttribute('aArm', new THREE.BufferAttribute(arm, 1))
  geo.computeBoundingBox()
  const box = geo.boundingBox!
  const H = box.max.y - box.min.y
  const load = async (url: string): Promise<THREE.Texture> => {
    const t = await take(url, loadTexture(url))
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 4
    return t
  }
  const [tF, tB] = await Promise.all([load(body.front), load(body.back)])
  const uniforms = {
    bF: { value: tF },
    bB: { value: tB },
    bO: { value: new THREE.Vector4((box.min.x + box.max.x) / 2, box.min.y, H, body.feet) },
    bS: { value: new THREE.Vector2(body.scaleH, body.scaleH / body.aspect) },
  }
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aArm;\nvarying vec3 vBP;\nvarying vec3 vBN;\nvarying float vArm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBP = position;\nvBN = normal;\nvArm = aArm;')
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vBP; varying vec3 vBN; varying float vArm;
uniform sampler2D bF; uniform sampler2D bB; uniform vec4 bO; uniform vec2 bS;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  float dx = (vBP.x - bO.x) / bO.z;
  float dy = (vBP.y - bO.y) / bO.z;
  float vv = 1.0 - bO.w + dy * bS.x;
  vec3 pf = texture2D(bF, vec2(0.5 + dx * bS.y, vv)).rgb;
  vec3 pb = texture2D(bB, vec2(0.5 - dx * bS.y, vv)).rgb;
  vec3 bg = vec3(0.791);
  vec3 pc = vBN.z >= 0.0 ? pf : pb;
  float ok = smoothstep(0.22, 0.4, distance(pc, bg));
  float w = smoothstep(0.12, 0.5, abs(normalize(vBN).z)) * (1.0 - smoothstep(0.15, 0.5, vArm)) * ok;
  diffuseColor.rgb = mix(diffuseColor.rgb, pc, w);
}`,
      )
  }
  mesh.material = mat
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
    const tip = wr.clone().add(wr.clone().sub(el).normalize().multiplyScalar(0.3))
    const segments: Array<[THREE.Vector3, THREE.Vector3, number]> = [
      [sh, el, 0.19],
      [el, wr, 0.15],
      [wr, tip, 0.22],
    ]
    const armBones = new Set<number>()
    const handBones = new Set<number>()
    bones.forEach((b, i) => {
      const n = b.name.replace('mixamorig', '')
      if (n === `${side}Arm` || n === `${side}ForeArm` || n.startsWith(`${side}Hand`)) armBones.add(i)
      if (n.startsWith(`${side}Hand`)) handBones.add(i)
    })
    for (let i = 0; i < position.count; i++) {
      // أي رأس يتبع اليد أو أصابعها بوزن واضح يبقى معها كاملًا، وإلا تمتد الأصابع كأعواد رفيعة خلفها
      let handWeight = 0
      for (let k = 0; k < 4; k++) if (handBones.has(skinIndex.getComponent(i, k))) handWeight += skinWeight.getComponent(i, k)
      if (handWeight > 0.25) continue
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
async function loadClip(url: string): Promise<THREE.AnimationClip | null> {
  if (!url.endsWith('.json')) return (await withRetry(async () => (await fbxLoader()).loadAsync(url))).animations[0] ?? null
  const j = await withRetry(async () => {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`${res.status} ${url}`)
    return (await res.json()) as PackedClip
  })
  const tracks = j.tracks.map((t) =>
    t.q ? new THREE.QuaternionKeyframeTrack(t.n, j.times, t.v) : new THREE.VectorKeyframeTrack(t.n, j.times, t.v),
  )
  return new THREE.AnimationClip(j.name, j.duration, tracks)
}

// حركات مقصوصة من مقاطع طويلة؛ تتكرر ذهابًا وإيابًا (ping-pong) فلا تظهر قفزة عند الإعادة
const PINGPONG = new Set(['idle', 'angry', 'ali-angry'])

// ملفات FBX فيها أسماء صور خامات قديمة (زي teacher-texture.png) مش موجودة على الموقع، وإحنا أصلًا
// بنبدّل الخامات بعد التحميل. فبنحوّل أي صورة يطلبها الـ FBX لبكسل شفاف بدل ما تطلع غلطة 404.
const EMPTY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
// (للتطوير بس: اللعبة نفسها ما بتحمّلش FBX، فالكود ده ملف منفصل ما بينزلش للطالب)
async function fbxLoader() {
  const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js')
  const manager = new THREE.LoadingManager()
  manager.setURLModifier((url) => (/\.(png|jpe?g|tga|bmp)(\?|$)/i.test(url) && !url.startsWith('data:') ? EMPTY_PNG : url))
  return new FBXLoader(manager)
}

export async function loadMixamoCharacter(opts: MixamoOptions): Promise<MixamoCharacter> {
  const missing: string[] = []
  for (const part of [opts.head, opts.hands]) {
    if (!part) continue
    begin(part.model, loadGltf(part.model))
    for (const url of [part.front, part.back]) begin(url, loadTexture(url))
  }
  if (opts.head) for (const url of [opts.head.left, opts.head.right]) begin(url, loadTexture(url))
  const entries = Object.entries(opts.animations)
  const clipsReady = Promise.all(entries.map(([, url]) => loadClip(url)))
  clipsReady.catch(() => undefined)
  // صورتين الأمام والخلف للتلوين بس، فاللي ليه خامة جاهزة (المستر) ما بيحمّلهمش غير لو الخامة فشلت
  const loadFigures = (): Promise<[FigureImage, FigureImage]> => Promise.all([loadFigureImage(opts.frontImage), loadFigureImage(opts.backImage)])
  const [fbx, uvTex, early2] = await Promise.all([
    withRetry(loadBody(opts.model)),
    opts.uvTexture
      ? withRetry(loadTexture(opts.uvTexture)).catch((e) => {
          console.warn('uv texture failed, falling back to vertex colours', e)
          missing.push('uv texture')
          return null
        })
      : Promise.resolve(null),
    opts.uvTexture ? null : loadFigures(),
  ])
  const figures = uvTex ? null : (early2 ?? (await loadFigures()))
  if (uvTex) {
    uvTex.colorSpace = THREE.SRGBColorSpace
    uvTex.anisotropy = 4
  }

  const meshes: THREE.SkinnedMesh[] = []
  fbx.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh)
  })
  for (const m of meshes) {
    isolateArms(fbx, m)
    // الوجهان: الشبكة المتولدة رقيقة عند حواف المعطف فنملأ الفتحات الظاهرة من الخلف
    if (uvTex) {
      m.material = new THREE.MeshLambertMaterial({ map: uvTex, side: THREE.DoubleSide })
    } else {
      bakeColors(m.geometry, figures![0], figures![1])
      m.material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })
    }
    m.frustumCulled = false
  }

  if (opts.body && !uvTex && meshes.length) {
    try {
      await applyBodyTexture(meshes[0], opts.body)
    } catch (e) {
      console.warn('body texture failed, keeping vertex colours', e)
      missing.push('body')
    }
  }
  if (opts.hands && meshes.length) {
    try {
      await attachHands(fbx, meshes[0], opts.hands)
    } catch (e) {
      console.warn('hand models failed, keeping the original hands', e)
      missing.push('hands')
    }
  }
  if (opts.head && meshes.length) {
    try {
      await attachHead(fbx, meshes[0], opts.head)
    } catch (e) {
      console.warn('hd head failed, keeping the original head', e)
      missing.push('head')
      opts.head = undefined
    }
  }
  if (opts.face && !opts.head && meshes.length) {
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
  const clips = await clipsReady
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

  compactCharacter(fbx)

  let current: THREE.AnimationAction | null = null
  const poses = new Map<string, THREE.Quaternion>()
  const tmp = new THREE.Euler()
  const character: MixamoCharacter = {
    root: wrapper,
    missing,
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

// صيغة خفيفة لمجسمات الشخصيات بدل FBX: كل نقطة متخزنة مرة واحدة (الـ FBX بيكررها مع كل مثلث)، والهيكل العظمي زي ما هو.
// الملف بيتعمل بـ tools/pack-character.ts من ملفات FBX الأصلية (design/characters/fbx)، وبيرجّع نفس شكل الكائن
// اللي كان بيطلع من FBXLoader بالظبط: نفس ترتيب النقط والعظام والأسماء، فباقي الكود ما بيحسش بفرق.
// الدقة: المكان وإحداثيات الصورة ووزن العظام 16 بت (على شخصية طولها متر و80، أقصى فرق حوالي جزء من 50 من المللي).
import * as THREE from 'three'

export interface PackNode {
  name: string
  type: 'Group' | 'Bone' | 'SkinnedMesh'
  parent: number
  p: number[]
  q: number[]
  s: number[]
}
export interface PackHeader {
  nodes: PackNode[]
  mesh: number
  bones: number[]
  inverses: number[]
  bind: number[]
  /** عدد النقط المميزة، وعدد أركان المثلثات */
  verts: number
  corners: number
  min: number[]
  size: number[]
  uv: { min: number[]; size: number[] } | null
  /** أطوال المقاطع بالبايت، بالترتيب */
  parts: number[]
}

const MAX = 65535

/** أرقام صغيرة = بايت واحد، والكبيرة أكتر */
export function readVarints(src: Uint8Array, count: number): Uint32Array {
  const out = new Uint32Array(count)
  let at = 0
  for (let i = 0; i < count; i++) {
    let v = 0
    let shift = 0
    let b: number
    do {
      b = src[at++]
      v |= (b & 127) << shift
      shift += 7
    } while (b & 128)
    out[i] = v >>> 0
  }
  return out
}

export function unpackCharacter(buf: ArrayBuffer): THREE.Group {
  const headLen = new DataView(buf).getUint32(0, true)
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, headLen))) as PackHeader
  let at = 4 + headLen
  const part = h.parts.map((len) => {
    const a = new Uint8Array(buf, at, len)
    at += len
    return a
  })
  const [pIndex, pPos, pUv, pBone, pWeight] = part

  // المثلثات: 0 = نقطة جديدة، وغير كده = الرجوع كام نقطة لورا
  const back = readVarints(pIndex, h.corners)
  const index = new Uint32Array(h.corners)
  // كل نقطة جديدة بتتحسب كفرق عن نقطة معروفة في نفس المثلث (أو اللي قبلها)
  const near = new Int32Array(h.verts)
  let next = 0
  for (let i = 0; i < h.corners; i++) {
    if (back[i] === 0) {
      const t = i % 3
      near[next] = t ? index[i - 1] : next - 1
      index[i] = next++
    } else index[i] = next - back[i]
  }
  // قيم 16 بت: البايت العالي لوحده والواطي لوحده (بينضغطوا أحسن)
  const deltas = (src: Uint8Array, width: number): Uint16Array => {
    const n = h.verts * width
    const out = new Uint16Array(n)
    for (let k = 0; k < width; k++)
      for (let v = 0; v < h.verts; v++) {
        const j = k * h.verts + v
        const z = (src[j] << 8) | src[n + j]
        const d = (z >>> 1) ^ -(z & 1)
        out[v * width + k] = (near[v] >= 0 ? out[near[v] * width + k] : 0) + d
      }
    return out
  }
  const pos16 = deltas(pPos, 3)
  const uv16 = h.uv ? deltas(pUv, 2) : null
  const w16 = deltas(pWeight, 4)

  const position = new Float32Array(h.corners * 3)
  const uv = h.uv ? new Float32Array(h.corners * 2) : null
  const skinIndex = new Uint16Array(h.corners * 4)
  const skinWeight = new Float32Array(h.corners * 4)
  for (let i = 0; i < h.corners; i++) {
    const v = index[i]
    for (let k = 0; k < 3; k++) position[i * 3 + k] = h.min[k] + (pos16[v * 3 + k] / MAX) * h.size[k]
    if (uv && uv16) for (let k = 0; k < 2; k++) uv[i * 2 + k] = h.uv!.min[k] + (uv16[v * 2 + k] / MAX) * h.uv!.size[k]
    for (let k = 0; k < 4; k++) {
      skinIndex[i * 4 + k] = pBone[k * h.verts + v]
      skinWeight[i * 4 + k] = w16[v * 4 + k] / MAX
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4))
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4))
  if (uv) geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))

  const objects = h.nodes.map((n) => {
    const o = n.type === 'Bone' ? new THREE.Bone() : n.type === 'SkinnedMesh' ? new THREE.SkinnedMesh(geometry) : new THREE.Group()
    o.name = n.name
    o.position.fromArray(n.p)
    o.quaternion.fromArray(n.q)
    o.scale.fromArray(n.s)
    return o
  })
  h.nodes.forEach((n, i) => {
    if (n.parent >= 0) objects[n.parent].add(objects[i])
  })
  objects[0].updateMatrixWorld(true)
  const inverses = h.bones.map((_, i) => new THREE.Matrix4().fromArray(h.inverses, i * 16))
  const mesh = objects[h.mesh] as THREE.SkinnedMesh
  mesh.bind(new THREE.Skeleton(h.bones.map((i) => objects[i] as THREE.Bone), inverses), new THREE.Matrix4().fromArray(h.bind))
  return objects[0] as THREE.Group
}

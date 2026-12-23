// يحوّل مجسم شخصية من FBX لصيغة اللعبة الخفيفة (src/game/characterPack.ts) ويقيس الفرق عن الأصل.
// التشغيل: node tools/pack-character.ts <in.fbx> <out.bin>
import { readFileSync, writeFileSync } from 'node:fs'
import { brotliCompressSync } from 'node:zlib'
import * as THREE from 'three'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { unpackCharacter, type PackHeader } from '../src/game/characterPack.ts'

const g = globalThis as unknown as Record<string, unknown>
g.self ??= globalThis
g.document ??= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) }

const [input, output] = process.argv.slice(2)
const file = readFileSync(input)
const fbx = new FBXLoader().parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer, '')
const nodes: THREE.Object3D[] = []
fbx.traverse((o) => nodes.push(o))
const skinned = nodes.filter((o) => (o as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh[]
if (skinned.length !== 1) throw new Error('expected one skinned mesh, got ' + skinned.length)
const other = nodes.filter((o) => !['Group', 'Bone', 'SkinnedMesh'].includes(o.type))
if (other.length) throw new Error('unexpected nodes: ' + other.map((o) => o.type).join())
const mesh = skinned[0]
const geo = mesh.geometry
if (geo.index) throw new Error('indexed geometry not expected')
const known = ['position', 'skinIndex', 'skinWeight', 'uv', 'normal']
const extra = Object.keys(geo.attributes).filter((k) => !known.includes(k))
if (extra.length) throw new Error('unexpected attributes: ' + extra.join())
const [pos, si, sw, uv] = ['position', 'skinIndex', 'skinWeight', 'uv'].map((k) => geo.attributes[k] as THREE.BufferAttribute | undefined)
if (!pos || !si || !sw) throw new Error('missing attributes')
const corners = pos.count

const range = (a: THREE.BufferAttribute): { min: number[]; size: number[] } => {
  const min = Array(a.itemSize).fill(Infinity) as number[]
  const max = Array(a.itemSize).fill(-Infinity) as number[]
  for (let i = 0; i < a.count; i++)
    for (let k = 0; k < a.itemSize; k++) {
      min[k] = Math.min(min[k], a.getComponent(i, k))
      max[k] = Math.max(max[k], a.getComponent(i, k))
    }
  return { min, size: min.map((m, k) => max[k] - m || 1) }
}
const pr = range(pos)
const ur = uv ? range(uv) : null

// النقط المميزة بترتيب أول ظهور
const seen = new Map<string, number>()
const first: number[] = []
const back: number[] = []
const near: number[] = []
const index: number[] = []
for (let i = 0; i < corners; i++) {
  const key = [0, 1, 2].map((k) => pos.getComponent(i, k)).concat(uv ? [uv.getX(i), uv.getY(i)] : [], [0, 1, 2, 3].map((k) => si.getComponent(i, k)), [0, 1, 2, 3].map((k) => sw.getComponent(i, k))).join()
  let v = seen.get(key)
  if (v === undefined) {
    v = first.length
    near.push(i % 3 ? index[i - 1] : v - 1)
    seen.set(key, v)
    first.push(i)
    back.push(0)
  } else back.push(first.length - v)
  index.push(v)
}
const verts = first.length

const varints = (values: number[]): Uint8Array => {
  const out: number[] = []
  for (let v of values) {
    while (v > 127) {
      out.push((v & 127) | 128)
      v >>>= 7
    }
    out.push(v)
  }
  return Uint8Array.from(out)
}
const deltas = (width: number, q: (corner: number, k: number) => number): Uint8Array => {
  const n = verts * width
  const vals = new Uint16Array(n)
  for (let v = 0; v < verts; v++) for (let k = 0; k < width; k++) vals[v * width + k] = Math.round(q(first[v], k) * 65535)
  const out = new Uint8Array(n * 2)
  for (let k = 0; k < width; k++)
    for (let v = 0; v < verts; v++) {
      const d = ((vals[v * width + k] - (near[v] >= 0 ? vals[near[v] * width + k] : 0)) << 16) >> 16
      const z = ((d << 1) ^ (d >> 31)) & 0xffff
      out[k * verts + v] = z >> 8
      out[n + k * verts + v] = z & 255
    }
  return out
}
const bones = new Uint8Array(verts * 4)
for (let v = 0; v < verts; v++) for (let k = 0; k < 4; k++) bones[k * verts + v] = si.getComponent(first[v], k)

const parts = [
  varints(back),
  deltas(3, (c, k) => (pos.getComponent(c, k) - pr.min[k]) / pr.size[k]),
  uv && ur ? deltas(2, (c, k) => (uv.getComponent(c, k) - ur.min[k]) / ur.size[k]) : new Uint8Array(),
  bones,
  deltas(4, (c, k) => sw.getComponent(c, k)),
]
const header: PackHeader = {
  nodes: nodes.map((o) => ({ name: o.name, type: o.type as 'Group', parent: o.parent ? nodes.indexOf(o.parent) : -1, p: o.position.toArray(), q: o.quaternion.toArray() as number[], s: o.scale.toArray() })),
  mesh: nodes.indexOf(mesh),
  bones: mesh.skeleton.bones.map((b) => nodes.indexOf(b)),
  inverses: mesh.skeleton.boneInverses.flatMap((m) => m.toArray()),
  bind: mesh.bindMatrix.toArray(),
  verts,
  corners,
  min: pr.min,
  size: pr.size,
  uv: ur,
  parts: parts.map((p) => p.length),
}
const head = new TextEncoder().encode(JSON.stringify(header))
const len = new Uint8Array(4)
new DataView(len.buffer).setUint32(0, head.length, true)
const out = Buffer.concat([len, head, ...parts])
writeFileSync(output, out)

// الفرق عن الأصل بعد الفك
const back2 = unpackCharacter(out.buffer.slice(out.byteOffset, out.byteOffset + out.length) as ArrayBuffer)
const nodes2: THREE.Object3D[] = []
back2.traverse((o) => nodes2.push(o))
const m2 = nodes2.find((o) => (o as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh
const worst = (name: string): number => {
  const [a, b] = [geo.attributes[name].array, m2.geometry.attributes[name].array]
  if (a.length !== b.length) throw new Error(name + ' length')
  let w = 0
  for (let i = 0; i < a.length; i++) w = Math.max(w, Math.abs(a[i] - b[i]))
  return w
}
fbx.updateMatrixWorld(true)
back2.updateMatrixWorld(true)
let matrix = 0
nodes.forEach((o, i) => {
  if (o.name !== nodes2[i].name || o.type !== nodes2[i].type) throw new Error('tree differs at ' + o.name)
  o.matrixWorld.elements.forEach((e, k) => (matrix = Math.max(matrix, Math.abs(e - nodes2[i].matrixWorld.elements[k]))))
})
const height = pr.size[1]
const kb = (b: Uint8Array): string => Math.round(brotliCompressSync(b).length / 1024) + 'KB'
console.log(`${input}: ${corners} corners -> ${verts} vertices`)
console.log(`  download ${kb(file)} -> ${kb(out)} (${parts.map((p) => kb(p)).join(' + ')})`)
console.log(`  worst position error ${((worst('position') / height) * 1800).toFixed(4)} mm on a 1.8 m person, skeleton error ${matrix.toExponential(1)}, bones ${worst('skinIndex')}, weights ${worst('skinWeight').toExponential(1)}${uv ? ', uv ' + (worst('uv') * 2048).toFixed(3) + ' px of 2048' : ''}`)

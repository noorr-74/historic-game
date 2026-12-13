// usage: node prepare.mjs in.glb outPrefix targetTriangles
// weld -> simplify -> drop small floating pieces -> write outPrefix.glb and outPrefix.obj (for Mixamo)
import { NodeIO } from '@gltf-transform/core'
import { weld, simplify, dedup, prune } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import { writeFileSync } from 'node:fs'

const [input, outPrefix, target = '35000'] = process.argv.slice(2)
await MeshoptSimplifier.ready
const io = new NodeIO()
const doc = await io.read(input)

const triCount = () => {
  let t = 0
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) t += p.getIndices().getCount() / 3
  return Math.round(t)
}
console.log('input triangles', triCount())
await doc.transform(weld({ tolerance: 0.00005 }))
const welded = triCount()
await doc.transform(
  simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, Number(target) / welded), error: 0.01 }),
  dedup(),
  prune(),
)
console.log('simplified triangles', triCount())

// remove long thin sliver triangles (generation artifacts such as stray spikes), then floating pieces
for (const mesh of doc.getRoot().listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION')
    const idxAcc = prim.getIndices()
    const idx = idxAcc.getArray()
    const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0]
    const kept = []
    let slivers = 0
    for (let i = 0; i < idx.length; i += 3) {
      pos.getElement(idx[i], a)
      pos.getElement(idx[i + 1], b)
      pos.getElement(idx[i + 2], c)
      const e = [Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), Math.hypot(b[0] - c[0], b[1] - c[1], b[2] - c[2]), Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2])]
      const L = Math.max(...e)
      const s = (e[0] + e[1] + e[2]) / 2
      const area = Math.sqrt(Math.max(0, s * (s - e[0]) * (s - e[1]) * (s - e[2])))
      if (L > 0.14 && area / (L * L) < 0.05) slivers++
      else kept.push(idx[i], idx[i + 1], idx[i + 2])
    }
    console.log('sliver triangles removed', slivers)
    idxAcc.setArray(new Uint32Array(kept))
  }
}
// remove floating components (e.g. stray slivers) smaller than 3% of the biggest one
for (const mesh of doc.getRoot().listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const idxAcc = prim.getIndices()
    const idx = idxAcc.getArray()
    const n = prim.getAttribute('POSITION').getCount()
    const parent = new Int32Array(n).map((_, i) => i)
    const find = (a) => {
      while (parent[a] !== a) {
        parent[a] = parent[parent[a]]
        a = parent[a]
      }
      return a
    }
    for (let i = 0; i < idx.length; i += 3) {
      const a = find(idx[i]), b = find(idx[i + 1]), c = find(idx[i + 2])
      parent[b] = a
      parent[c] = a
    }
    const count = new Map()
    for (let i = 0; i < idx.length; i += 3) {
      const r = find(idx[i])
      count.set(r, (count.get(r) ?? 0) + 1)
    }
    const biggest = Math.max(...count.values())
    const keep = new Set([...count].filter(([, c]) => c >= biggest * 0.03).map(([r]) => r))
    const kept = []
    for (let i = 0; i < idx.length; i += 3) if (keep.has(find(idx[i]))) kept.push(idx[i], idx[i + 1], idx[i + 2])
    console.log('components', count.size, 'kept', keep.size, 'removed triangles', (idx.length - kept.length) / 3)
    idxAcc.setArray(new Uint32Array(kept))
  }
}
await doc.transform(prune(), dedup())
console.log('final triangles', triCount())
await io.write(`${outPrefix}.glb`, doc)

// OBJ for Mixamo (positions + faces only)
const lines = []
let offset = 1
for (const mesh of doc.getRoot().listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION')
    const idx = prim.getIndices().getArray()
    const p = [0, 0, 0]
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, p)
      lines.push(`v ${p[0].toFixed(5)} ${p[1].toFixed(5)} ${p[2].toFixed(5)}`)
    }
    for (let i = 0; i < idx.length; i += 3) lines.push(`f ${idx[i] + offset} ${idx[i + 1] + offset} ${idx[i + 2] + offset}`)
    offset += pos.getCount()
  }
}
writeFileSync(`${outPrefix}.obj`, lines.join('\n') + '\n')
console.log('wrote', `${outPrefix}.glb`, `${outPrefix}.obj`)

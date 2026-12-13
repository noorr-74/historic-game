// usage: node simplify.mjs in.glb out.glb targetTriangles
import { NodeIO } from '@gltf-transform/core'
import { weld, simplify, dedup, prune } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'

const [input, output, target = '35000'] = process.argv.slice(2)
await MeshoptSimplifier.ready
const io = new NodeIO()
const doc = await io.read(input)

const count = () => {
  let tris = 0
  let verts = 0
  for (const mesh of doc.getRoot().listMeshes())
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices()
      tris += (idx ? idx.getCount() : prim.getAttribute('POSITION').getCount()) / 3
      verts += prim.getAttribute('POSITION').getCount()
    }
  return { tris: Math.round(tris), verts }
}

console.log('before', JSON.stringify(count()))
await doc.transform(weld({ tolerance: 0.0001 }))
const welded = count()
console.log('welded', JSON.stringify(welded))
const ratio = Math.min(1, Number(target) / welded.tris)
await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.01, lockBorder: false }), dedup(), prune())
console.log('after ', JSON.stringify(count()), 'ratio', ratio.toFixed(3))
await io.write(output, doc)

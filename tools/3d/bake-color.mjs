// Orthographic colour projection onto vertex colours.
// usage: node bake-color.mjs in.glb out.glb front.png [back.png]
// The mesh faces +z (front view camera on +z). Image figure bbox is auto-detected from the flat background.
import { NodeIO } from '@gltf-transform/core'
import { normals } from '@gltf-transform/functions'
import { PNG } from 'pngjs'
import { readFileSync } from 'node:fs'

const [input, output, frontPath, backPath] = process.argv.slice(2)

function loadImage(path) {
  const png = PNG.sync.read(readFileSync(path))
  const { width, height, data } = png
  const px = (x, y) => {
    const i = (Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))) * 4
    return [data[i], data[i + 1], data[i + 2], data[i + 3]]
  }
  // background = median of the four corner pixels
  const corners = [px(2, 2), px(width - 3, 2), px(2, height - 3), px(width - 3, height - 3)]
  const bg = [0, 1, 2].map((c) => corners.map((p) => p[c]).sort((a, b) => a - b)[1])
  let minX = width, maxX = 0, minY = height, maxY = 0
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const p = px(x, y)
      const d = Math.abs(p[0] - bg[0]) + Math.abs(p[1] - bg[1]) + Math.abs(p[2] - bg[2])
      if (d > 45 && p[3] > 128) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  const sample = (u, v) => {
    // u,v in 0..1 over the figure bbox; v=0 is the top
    const fx = minX + u * (maxX - minX)
    const fy = minY + v * (maxY - minY)
    const x0 = Math.floor(fx), y0 = Math.floor(fy)
    const tx = fx - x0, ty = fy - y0
    const out = [0, 0, 0]
    for (const [dx, dy, w] of [[0, 0, (1 - tx) * (1 - ty)], [1, 0, tx * (1 - ty)], [0, 1, (1 - tx) * ty], [1, 1, tx * ty]]) {
      const p = px(x0 + dx, y0 + dy)
      for (let c = 0; c < 3; c++) out[c] += p[c] * w
    }
    return out
  }
  console.log(path.split(/[\\/]/).pop(), `${width}x${height}`, 'figure bbox', [minX, minY, maxX, maxY].join(','), 'bg', bg.join(','))
  return { sample }
}

const front = loadImage(frontPath)
const back = backPath ? loadImage(backPath) : null

const io = new NodeIO()
const doc = await io.read(input)
await doc.transform(normals({ overwrite: false }))

const srgbToLinear = (c) => {
  const s = c / 255
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
}

for (const mesh of doc.getRoot().listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION')
    const nor = prim.getAttribute('NORMAL')
    const n = pos.getCount()
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
    const p = [0, 0, 0]
    for (let i = 0; i < n; i++) {
      pos.getElement(i, p)
      if (p[0] < minX) minX = p[0]
      if (p[0] > maxX) maxX = p[0]
      if (p[1] < minY) minY = p[1]
      if (p[1] > maxY) maxY = p[1]
    }
    const colors = new Float32Array(n * 3)
    const nn = [0, 0, 0]
    for (let i = 0; i < n; i++) {
      pos.getElement(i, p)
      nor.getElement(i, nn)
      const u = (p[0] - minX) / (maxX - minX)
      const v = 1 - (p[1] - minY) / (maxY - minY)
      const cf = front.sample(u, v)
      const cb = back ? back.sample(1 - u, v) : front.sample(u, v)
      // weights by how much the surface faces each camera; side surfaces blend both
      const wf = Math.pow(Math.max(0, nn[2]) + 0.15, 2)
      const wb = Math.pow(Math.max(0, -nn[2]) + 0.15, 2)
      const s = wf + wb
      for (let c = 0; c < 3; c++) colors[i * 3 + c] = srgbToLinear((cf[c] * wf + cb[c] * wb) / s)
    }
    const acc = doc.createAccessor().setType('VEC3').setArray(colors)
    prim.setAttribute('COLOR_0', acc)
  }
}
await io.write(output, doc)
console.log('written', output)

// تخفيف مجسمات الشخصيات على كارت الشاشة من غير ما الشكل يتغير.
// المجسم بييجي كل مثلث فيه بنقطه لوحده، فالنقطة الواحدة متكررة كذا مرة والموبايل بيحسبها كل مرة في كل لقطة.
// هنا النقط المتطابقة بالظبط (كل البتات) بتبقى نقطة واحدة، والأرقام بتتخزن في مساحة أقل.
import * as THREE from 'three'

type Arr = THREE.TypedArray

/** بيدمج النقط المتطابقة بالظبط. المثلثات وترتيبها زي ما هم */
function mergeExact(geo: THREE.BufferGeometry): void {
  const attrs = Object.values(geo.attributes) as THREE.BufferAttribute[]
  const count = geo.attributes.position.count
  const parts: Array<{ words: Uint32Array; size: number }> = []
  for (const a of attrs) {
    const bytes = a.itemSize * a.array.BYTES_PER_ELEMENT
    // حاجة مش متوقعة: نسيب المجسم زي ما هو
    if ((a as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute || bytes % 4 || a.array.byteOffset % 4) return
    parts.push({ words: new Uint32Array(a.array.buffer, a.array.byteOffset, (count * bytes) / 4), size: bytes / 4 })
  }
  const index = geo.index
  const corners = index ? index.count : count
  let cap = 1
  while (cap < corners * 2) cap *= 2
  const table = new Int32Array(cap).fill(-1)
  const next = new Uint32Array(corners)
  const from = new Uint32Array(corners)
  let used = 0
  const same = (i: number, j: number): boolean => {
    for (const { words, size } of parts) for (let k = 0; k < size; k++) if (words[i * size + k] !== words[j * size + k]) return false
    return true
  }
  for (let c = 0; c < corners; c++) {
    const i = index ? index.getX(c) : c
    let h = 2166136261
    for (const { words, size } of parts) for (let k = 0; k < size; k++) h = Math.imul(h ^ words[i * size + k], 16777619)
    h ^= h >>> 15
    let slot = h & (cap - 1)
    while (table[slot] >= 0 && !same(from[table[slot]], i)) slot = (slot + 1) & (cap - 1)
    if (table[slot] < 0) {
      table[slot] = used
      from[used++] = i
    }
    next[c] = table[slot]
    // مفيش تكرار يستاهل (محمد علي: كل نقطة لونها مختلف): ما نضيّعش وقت التحميل
    if (c === 3000 && used > 2700) return
  }
  if (used >= count) return
  for (const [name, a] of Object.entries(geo.attributes) as Array<[string, THREE.BufferAttribute]>) {
    const src = a.array as Arr
    const n = a.itemSize
    const out = new (src.constructor as new (len: number) => Arr)(used * n)
    for (let v = 0; v < used; v++) for (let k = 0; k < n; k++) out[v * n + k] = src[from[v] * n + k]
    geo.setAttribute(name, new THREE.BufferAttribute(out, n, a.normalized))
  }
  geo.setIndex(new THREE.BufferAttribute(used < 65536 ? Uint16Array.from(next) : next, 1))
}

/** أوزان العظام بـ 16 بت (فرق أقل من 1 على 65 ألف)، وأرقام العظام بـ 8 بت */
function packSkin(geo: THREE.BufferGeometry): void {
  const w = geo.attributes.skinWeight as THREE.BufferAttribute | undefined
  const s = geo.attributes.skinIndex as THREE.BufferAttribute | undefined
  if (w?.array instanceof Float32Array) {
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(Uint16Array.from(w.array, (v) => Math.round(THREE.MathUtils.clamp(v, 0, 1) * 65535)), 4, true))
  }
  if (s?.array instanceof Uint16Array && s.array.every((v) => v < 256)) geo.setAttribute('skinIndex', new THREE.BufferAttribute(Uint8Array.from(s.array), 4))
}

/** بعد ما الشخصية تتركّب كلها (بيتنده مرة واحدة أثناء التحميل) */
export function compactCharacter(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (!(o as THREE.SkinnedMesh).isSkinnedMesh) return
    const geo = (o as THREE.SkinnedMesh).geometry
    mergeExact(geo)
    packSkin(geo)
  })
}

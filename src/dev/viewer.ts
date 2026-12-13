// أداة تطوير: تعرض موديل GLB مع تدوير بالماوس. الاستخدام: /viewer.html?model=/design/proposals/models/x.glb&view=front|side|back
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

const params = new URLSearchParams(location.search)
const model = params.get('model') ?? ''
const view = params.get('view') ?? 'front'
const info = document.getElementById('info')!

const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setSize(innerWidth, innerHeight)
document.body.appendChild(renderer.domElement)

const scene = new THREE.Scene()
scene.background = new THREE.Color(0x8fa6b8)
scene.add(new THREE.HemisphereLight(0xffffff, 0x887766, 1.6))
const sun = new THREE.DirectionalLight(0xffffff, 2)
sun.position.set(2, 4, 5)
scene.add(sun)

const camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.01, 100)
const controls = new OrbitControls(camera, renderer.domElement)

new GLTFLoader().load(
  model,
  (gltf) => {
    const root = gltf.scene
    const box = new THREE.Box3().setFromObject(root)
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    root.position.sub(center)
    scene.add(root)
    let tris = 0
    let textured = false
    root.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh) {
        const idx = m.geometry.index
        tris += (idx ? idx.count : m.geometry.attributes.position.count) / 3
        const mat = m.material as THREE.MeshStandardMaterial
        if (mat.map || m.geometry.attributes.color) textured = true
      }
    })
    const h = Math.max(size.x, size.y, size.z)
    const dist = h * 2.4
    const dir = view === 'side' ? new THREE.Vector3(1, 0.05, 0) : view === 'back' ? new THREE.Vector3(0, 0.05, -1) : new THREE.Vector3(0, 0.05, 1)
    camera.position.copy(dir.multiplyScalar(dist))
    controls.target.set(0, 0, 0)
    controls.update()
    info.textContent = `size ${size.x.toFixed(2)}×${size.y.toFixed(2)}×${size.z.toFixed(2)} | triangles ${Math.round(tris)} | textured/colored: ${textured}`
    ;(window as unknown as { __viewerReady: boolean }).__viewerReady = true
  },
  undefined,
  (e) => {
    info.textContent = 'load error: ' + String(e)
  },
)

renderer.setAnimationLoop(() => {
  controls.update()
  renderer.render(scene, camera)
})
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
})

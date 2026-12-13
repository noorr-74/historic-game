// أداة تطوير: تعرض موديل GLB أو FBX (مع حركات) بتدوير بالماوس.
// /viewer.html?model=/design/.../x.glb&view=front|side|back
// /viewer.html?model=/design/.../x.fbx&anim=/design/.../Run.fbx
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { loadMixamoCharacter } from '../game/mixamoCharacter'

const params = new URLSearchParams(location.search)
const model = params.get('model') ?? ''
const animUrl = params.get('anim')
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

const camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.01, 1000)
const controls = new OrbitControls(camera, renderer.domElement)
let mixer: THREE.AnimationMixer | null = null
let mixerHook: ((dt: number) => void) | null = null
const clock = new THREE.Clock()

function frame(root: THREE.Object3D, text: string): void {
  const box = new THREE.Box3().setFromObject(root)
  const size = box.getSize(new THREE.Vector3())
  const center = box.getCenter(new THREE.Vector3())
  root.position.sub(center)
  scene.add(root)
  const h = Math.max(size.x, size.y, size.z)
  const dir = view === 'side' ? new THREE.Vector3(1, 0.05, 0) : view === 'back' ? new THREE.Vector3(0, 0.05, -1) : new THREE.Vector3(0, 0.05, 1)
  camera.position.copy(dir.multiplyScalar(h * 2.4))
  controls.target.set(0, 0, 0)
  controls.update()
  info.innerHTML = `size ${size.x.toFixed(2)}×${size.y.toFixed(2)}×${size.z.toFixed(2)}<br>${text}`
  ;(window as unknown as { __viewerReady: boolean }).__viewerReady = true
}

function describe(root: THREE.Object3D): string {
  let tris = 0
  let bones = 0
  let skinned = 0
  const names: string[] = []
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (m.isMesh) {
      const idx = m.geometry.index
      tris += (idx ? idx.count : m.geometry.attributes.position.count) / 3
    }
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned++
    if ((o as THREE.Bone).isBone) {
      bones++
      if (names.length < 8) names.push(o.name)
    }
  })
  return `triangles ${Math.round(tris)} | skinned meshes ${skinned} | bones ${bones}<br>${names.join(', ')}`
}

try {
  const charName = params.get('char')
  if (charName) {
    // الشخصية الملوّنة كما ستظهر في اللعبة: /viewer.html?char=ali&play=run|idle
    const c = await loadMixamoCharacter({
      model: `/assets/models/${charName}/${charName}.fbx`,
      animations: { run: `/assets/models/${charName}/run.fbx`, idle: `/assets/models/${charName}/idle.fbx` },
      frontImage: `/assets/models/${charName}/front.png`,
      backImage: `/assets/models/${charName}/back.png`,
      height: 2,
    })
    c.play(params.get('play') ?? 'run', 0)
    scene.add(c.root)
    camera.position.set(0, 1.2, view === 'back' ? -6 : view === 'side' ? 0.01 : 6)
    if (view === 'side') camera.position.set(6, 1.2, 0)
    controls.target.set(0, 1, 0)
    controls.update()
    info.textContent = `${charName} | actions: ${Object.keys(c.actions).join(', ')}`
    mixerHook = (dt) => c.update(dt)
    ;(window as unknown as { __c: unknown }).__c = c
  } else if (model.toLowerCase().endsWith('.fbx')) {
    const root = await new FBXLoader().loadAsync(model)
    let text = describe(root)
    if (animUrl) {
      const a = await new FBXLoader().loadAsync(animUrl)
      const clip = a.animations[0]
      text += `<br>clip "${clip.name}" ${clip.duration.toFixed(2)}s, ${clip.tracks.length} tracks, first: ${clip.tracks[0]?.name}`
      mixer = new THREE.AnimationMixer(root)
      mixer.clipAction(clip).play()
      ;(window as unknown as { __v: unknown }).__v = { root, clip, mixer }
    } else if (root.animations.length) {
      text += `<br>embedded clip "${root.animations[0].name}" ${root.animations[0].duration.toFixed(2)}s`
      mixer = new THREE.AnimationMixer(root)
      mixer.clipAction(root.animations[0]).play()
    }
    frame(root, text)
  } else {
    const gltf = await new GLTFLoader().loadAsync(model)
    let colored = false
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh && m.geometry.attributes.color) colored = true
    })
    frame(gltf.scene, `${describe(gltf.scene)} | vertex colors: ${colored}`)
  }
} catch (e) {
  info.textContent = 'load error: ' + String(e)
}

renderer.setAnimationLoop(() => {
  const dt = clock.getDelta()
  mixer?.update(dt)
  mixerHook?.(dt)
  controls.update()
  renderer.render(scene, camera)
})
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
})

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
;(window as unknown as { __cam: unknown; __ctl: unknown }).__cam = camera
;(window as unknown as { __cam: unknown; __ctl: unknown }).__ctl = controls
let mixer: THREE.AnimationMixer | null = null
let mixerHook: ((dt: number) => void) | null = null
let loopOverride: (() => void) | null = null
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
      model: charName === 'teacher' && params.get('uv') !== '0' ? '/assets/models/teacher/teacher-uv.fbx' : `/assets/models/${charName}/${charName}.fbx`,
      uvTexture: charName === 'teacher' && params.get('uv') !== '0' ? '/assets/models/teacher/body-uv.webp' : undefined,
      animations: Object.fromEntries(
        ['run', 'idle', 'jump', 'slide', 'trip', 'ali-angry'].map((n) => [n, `/assets/models/anims/${n}.json`]),
      ),
      frontImage: `/assets/models/${charName}/front.webp`,
      backImage: `/assets/models/${charName}/back.webp`,
      face: {
        src: `/assets/models/${charName}/face.webp`,
        offset: [312, 0],
        figureBox: charName === 'ali' ? [28, 32, 996, 1502] : [50, 32, 972, 1502],
      },
      hands:
        charName === 'teacher' && params.get('hd2') !== '0'
          ? {
              model: '/assets/models/teacher/hand.glb',
              front: '/assets/models/teacher/hand-front.webp',
              back: '/assets/models/teacher/hand-back.webp',
              reachScale: Number(params.get('hr') ?? 1),
            }
          : undefined,
      body:
        charName === 'teacher' && params.get('bd') !== '0'
          ? {
              front: '/assets/models/teacher/body-front.webp',
              back: '/assets/models/teacher/body-back.webp',
              feet: Number(params.get('bf') ?? 0.9229),
              scaleH: Number(params.get('bs') ?? 1.0036),
              aspect: 2048 / 3072,
            }
          : undefined,
      head:
        charName === 'teacher' && params.get('hd') !== '0'
          ? {
              model: '/assets/models/teacher/head.glb',
              front: '/assets/models/teacher/head-front.webp',
              back: '/assets/models/teacher/head-back.webp',
              left: '/assets/models/teacher/head-left.webp',
              right: '/assets/models/teacher/head-right.webp',
              scale: params.get('hs') === null ? undefined : Number(params.get('hs')),
              hideFrom: params.get('hf') === null ? undefined : Number(params.get('hf')),
              offset: [Number(params.get('hx') ?? 0), Number(params.get('hy') ?? -0.05), Number(params.get('hz') ?? 0)],
            }
          : undefined,
      height: 2,
    })
    const playName = params.get('play') ?? 'run'
    c.play(playName, 0)
    const at = params.get('t')
    if (at !== null && c.actions[playName]) {
      // تجميد الحركة عند زمن محدد لفحص وضعية بعينها
      c.actions[playName].time = Number(at)
      c.actions[playName].timeScale = 0
    }
    scene.add(c.root)
    camera.position.set(0, 1.2, view === 'back' ? -6 : view === 'side' ? 0.01 : 6)
    if (view === 'side') camera.position.set(6, 1.2, 0)
    controls.target.set(0, 1, 0)
    controls.update()
    info.textContent = `${charName} | actions: ${Object.keys(c.actions).join(', ')}`
    const sheetN = Number(params.get('sheet') ?? 0)
    if (sheetN > 0 && c.actions[playName]) {
      // شريط لقطات: نفس الحركة عند N لحظات متساوية الفاصل (للمراجعة البصرية)
      const act = c.actions[playName]
      const dur = act.getClip().duration
      const camSheet = new THREE.PerspectiveCamera(30, innerWidth / sheetN / innerHeight, 0.1, 100)
      if (view === 'side') camSheet.position.set(6.5, 1.2, 0)
      else camSheet.position.set(0, 1.2, view === 'back' ? -6.5 : 6.5)
      camSheet.lookAt(0, 1.0, 0)
      loopOverride = () => {
        renderer.setScissorTest(true)
        renderer.setClearColor(0x8fa6b8)
        renderer.clear()
        for (let i = 0; i < sheetN; i++) {
          const w = innerWidth / sheetN
          renderer.setViewport(i * w, 0, w, innerHeight)
          renderer.setScissor(i * w, 0, w, innerHeight)
          act.time = (dur * i) / Math.max(1, sheetN - 1) * 0.999
          act.timeScale = 0
          c.update(0)
          renderer.render(scene, camSheet)
        }
      }
      info.textContent = `${charName} ${playName} ${dur.toFixed(2)}s × ${sheetN} frames`
    }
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
  if (loopOverride) {
    loopOverride()
    return
  }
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

// Run via bake_teacher_013.py. Match the exact expanded FBXLoader stream used by the game.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {Box3} from 'three'
const dir='design/proposals/models/teacher-'
const bytes=fs.readFileSync('public/assets/models/teacher/teacher.fbx')
const root=new FBXLoader().parse(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'')
root.updateMatrixWorld(true)
const mesh=root.children.find(o=>o.isSkinnedMesh), sk=mesh.skeleton, a=mesh.geometry.attributes
const n=a.position.count, png=fs.readFileSync(dir+'texture.png')
const doc={asset:{version:'2.0',generator:'Teacher UV 013'},scene:0,scenes:[{nodes:[0,1]}],nodes:[{name:mesh.name,mesh:0,skin:0}],accessors:[],bufferViews:[],materials:[{name:'Cairo',doubleSided:true,pbrMetallicRoughness:{baseColorTexture:{index:0},roughnessFactor:1,metallicFactor:0}}],textures:[{source:0}]}
const parts=[]
let size=0
function view(data){
 const buf=Buffer.from(data.buffer,data.byteOffset,data.byteLength)
 const i=doc.bufferViews.push({buffer:0,byteOffset:size,byteLength:buf.length})-1
 parts.push(buf,Buffer.alloc((4-buf.length%4)%4)); size+=Math.ceil(buf.length/4)*4
 return i
}
function acc(arr,type,k,info={}){
 return doc.accessors.push({bufferView:view(arr),componentType:arr instanceof Uint16Array?5123:5126,type,count:arr.length/k,...info})-1
}
const bones=[]
root.traverse(o=>{if(o.isBone)bones.push(o)})
const id=b=>1+bones.indexOf(b)
for(const b of bones){
 const obj={name:b.name,translation:b.position.toArray(),rotation:b.quaternion.toArray(),scale:b.scale.toArray()}
 if(b.children.length)obj.children=b.children.map(id)
 doc.nodes.push(obj)
}
doc.skins=[{skeleton:1,joints:sk.bones.map(id),inverseBindMatrices:acc(new Float32Array(sk.boneInverses.flatMap(m=>m.elements)),'MAT4',16)}]
const clip=root.animations[0],anim={name:clip.name,channels:[],samplers:[]}
for(const t of clip.tracks){
 const [name,prop]=t.name.split('.'),node=doc.nodes.findIndex(b=>b.name===name)
 assert(node>0)
 const path={quaternion:'rotation',position:'translation',scale:'scale'}[prop],k=t.getValueSize()
 anim.channels.push({sampler:anim.samplers.length,target:{node,path}})
 anim.samplers.push({input:acc(t.times,'SCALAR',1,{min:[t.times[0]],max:[t.times.at(-1)]}),output:acc(t.values,'VEC'+k,k)})
}
doc.animations=[anim]
const data=fs.readFileSync(0)
assert.equal(data.length,n*20)
mesh.geometry.computeBoundingBox()
const box=mesh.geometry.boundingBox
const attributes={POSITION:acc(a.position.array,'VEC3',3,{min:box.min.toArray(),max:box.max.toArray()}),NORMAL:acc(new Float32Array(data.buffer,data.byteOffset+n*8,n*3),'VEC3',3),TEXCOORD_0:acc(new Float32Array(data.buffer,data.byteOffset,n*2),'VEC2',2),JOINTS_0:acc(new Uint16Array(a.skinIndex.array),'VEC4',4),WEIGHTS_0:acc(a.skinWeight.array,'VEC4',4)}
doc.meshes=[{name:mesh.name,primitives:[{attributes,material:0}]}]
doc.images=[{mimeType:'image/png',bufferView:view(png)}]
doc.buffers=[{byteLength:size}]
const json=Buffer.from(JSON.stringify(doc)),len=Math.ceil(json.length/4)*4
const u=(...ns)=>Buffer.from(new Uint32Array(ns).buffer)
const file=Buffer.concat([u(0x46546c67,2,28+len+size,len,0x4e4f534a),json,Buffer.alloc(len-json.length,32),u(size,0x004e4942),...parts])
// Node lacks a browser bitmap decoder. Verify embedded bytes, decode image separately in Blender.
globalThis.self=globalThis
globalThis.createImageBitmap=async blob=>{assert(Buffer.from(await blob.arrayBuffer()).equals(png));return {width:2048,height:2048}}
const result=await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset,file.byteOffset+file.length),'')
const out=result.scene.children.find(o=>o.isSkinnedMesh)
assert(out.material.map)
result.scene.updateMatrixWorld(true)
assert.deepEqual(sk.bones.map(b=>b.name),out.skeleton.bones.map(b=>b.name))
for(const key of ['skinIndex','position','skinWeight']){
 const old=a[key].array,cur=out.geometry.attributes[key].array
 assert.equal(old.length,cur.length)
 let max=0
 for(let i=0;i<old.length;i++)max=Math.max(max,Math.abs(old[i]-cur[i]))
 console.log(key,max);assert(max<2e-7)
}
const b0=new Box3().setFromObject(root,true),b1=new Box3().setFromObject(result.scene,true)
console.log('bounds',b0.min.distanceTo(b1.min),b0.max.distanceTo(b1.max),n,bones.length,result.animations.length)
assert(b0.min.distanceTo(b1.min)<1e-5&&b0.max.distanceTo(b1.max)<1e-5)
fs.writeFileSync(dir+'textured.glb',file,{flag:'wx'})

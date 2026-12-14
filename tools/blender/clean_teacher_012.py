import bpy,bmesh,os,collections,math
from mathutils import Vector
from io_scene_fbx import parse_fbx
src='public/assets/models/teacher/teacher.fbx'
dst='design/proposals/models/teacher-clean.fbx'
pic='design/proposals/models/teacher-clean-compare.png'
def meta(path):
 root=parse_fbx.parse(path)[0]
 settings=next(x for x in root.elems if x.id==b'GlobalSettings')
 return {p.props[0].decode():p.props[-1] for p in settings.elems[1].elems if b'Axis' in p.props[0] or b'Unit' in p.props[0]}
def load(path):
 bpy.ops.wm.read_factory_settings(use_empty=True)
 bpy.ops.import_scene.fbx(filepath=os.path.abspath(path),use_anim=False)
 mesh,=[x for x in bpy.context.scene.objects if x.type=='MESH']
 return mesh,mesh.find_armature()
def components(bm):
 seen=set()
 result=[]
 for v in bm.verts:
  if v in seen:continue
  part=[v];seen.add(v)
  for a in part:
   for e in a.link_edges:
    b=e.other_vert(a)
    if b not in seen:seen.add(b);part.append(b)
  result.append((sum(len(a.link_faces) for a in part)//3,part))
 return sorted(result,key=lambda x:-x[0])
from io_scene_fbx import encode_bin
root,ver=parse_fbx.parse(src)
ob=next(x for x in root.elems if x.id==b'Objects')
g=next(x for x in ob.elems if x.id==b'Geometry')
idx=g.elems[1].props[0]
tris=[(idx[i],idx[i+1],~idx[i+2]) for i in range(0,len(idx),3)]

from hashlib import sha256
from array import array
from pathlib import Path
assert sha256(Path(src).read_bytes()).hexdigest().upper()=='F51A91521887C3DB9ECA9A6D6F6C446B0EF2D99FEFB8CAFF6E0C59013E66D9BA'
def stats(bm):
 return (len(bm.verts),len(bm.faces),sum(e.is_boundary for e in bm.edges),sum(not e.is_manifold for e in bm.edges),len(components(bm)))
def snapshot(m,a):
 return ([(b.name,b.parent.name if b.parent else '') for b in a.data.bones],list(m.vertex_groups.keys()),[(tuple(v.co),[(i.group,i.weight) for i in v.groups]) for v in m.data.vertices])
m,a=load(src)
original=snapshot(m,a)
before=[tuple(p.vertices) for p in m.data.polygons]
bm=bmesh.new();bm.from_mesh(m.data)
print('before',stats(bm))
assert stats(bm)==(19002,37999,2,3,1)
# Blender already removed one reversed duplicate. Its twin is a dangling fin.
bmesh.ops.remove_doubles(bm,verts=list(bm.verts),dist=1e-6)
bmesh.ops.dissolve_degenerate(bm,edges=list(bm.edges),dist=1e-7)
bm.verts.ensure_lookup_table()
v=bm.verts[5736]
assert len(v.link_faces)==1 and all(e.is_boundary for e in v.link_edges)
assert set(j.index for j in v.link_faces[0].verts)=={5734,5735,5736}
bmesh.ops.delete(bm,geom=[v],context='VERTS')
for count,part in components(bm):
 if count<200:bmesh.ops.delete(bm,geom=part,context='VERTS')
edges=[e for e in bm.edges if e.is_boundary]
rim={v for e in edges for v in e.verts if .48<v.co.y<.68}
if rim:bmesh.ops.smooth_vert(bm,verts=list(rim),factor=.12,use_axis_x=True,use_axis_y=True,use_axis_z=True)
if edges:bmesh.ops.holes_fill(bm,edges=edges,sides=8)
print('after',stats(bm))
assert stats(bm)==(19001,37998,0,0,1) and all(e.is_contiguous for e in bm.edges)
bm.verts.index_update()
# Use Blender's binary FBX encoder to preserve Mixamo bind matrices, clip, axes and cluster order.
drop=5736
remap=lambda j:j-int(j>drop)
keep=[tuple(map(remap,f)) for f in tris if drop not in f]
assert collections.Counter(tuple(sorted(f)) for f in keep)==collections.Counter(tuple(sorted(v.index for v in f.verts)) for f in bm.faces)
bm.free()
del g.elems[0].props[0][3*drop:3*drop+3]
idx[:]=array(idx.typecode,(n for i,j,k in keep for n in (i,j,~k)))
for x in ob.elems:
 if x.id==b'Deformer' and x.props[2]==b'Cluster':
  ix,wt=[next(e for e in x.elems if e.id==key).props[0] for key in (b'Indexes',b'Weights')]
  assert len(ix)==len(wt)
  wt[:]=array(wt.typecode,(w for j,w in zip(ix,wt) if j!=drop))
  ix[:]=array(ix.typecode,(remap(j) for j in ix if j!=drop))
def pack(e):
 out=encode_bin.FBXElem(e.id)
 types=dict(C='char',D='float64',d='float64_array',f='float32_array',I='int32',i='int32_array',L='int64',l='int64_array',R='bytes',S='string')
 for k,p in zip(e.props_type,e.props):getattr(out,'add_'+types[chr(k)])(p)
 out.elems=[pack(child) for child in e.elems]
 return out
payload=pack(root)
if not Path(dst).exists():encode_bin.write(dst,payload,ver)
assert meta(src)==meta(dst)
m,a=load(dst)
del original[2][drop]
assert original==snapshot(m,a)
bm=bmesh.new();bm.from_mesh(m.data)
print('verified',stats(bm),len(a.data.bones),len(m.vertex_groups))
assert stats(bm)==(19001,37998,0,0,1)
bm.free()

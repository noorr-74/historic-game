import bpy, numpy as np, os, sys, math, zlib, struct, json, subprocess, base64
from pathlib import Path
from io_scene_fbx import parse_fbx,encode_bin
from array import array
src='public/assets/models/teacher/teacher.fbx'
folder=Path('design/proposals/models')
tex=folder/'teacher-texture.png'
fbx=folder/'teacher-textured.fbx'
glb=folder/'teacher-textured.glb'
pic=folder/'teacher-textured-compare.png'
N=2048
def png(a):
 def chunk(k,b):
  return struct.pack('>I',len(b))+k+b+struct.pack('>I',zlib.crc32(k+b))
 h,w=a.shape[:2]
 return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(b''.join(b'\0'+row.tobytes() for row in a)))+chunk(b'IEND',b'')
def write(p,b):
 with p.open('xb') as f:f.write(b)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=os.path.abspath(src),use_anim=False)
m,=[o for o in bpy.context.scene.objects if o.type=='MESH']
me=m.data
bpy.context.view_layer.objects.active=m
bpy.ops.object.select_all(action='DESELECT')
m.select_set(True)
V=np.array([v.co[:] for v in me.vertices],np.float32)
F=np.array([p.vertices[:] for p in me.polygons])
norm=np.array([v.normal[:] for v in me.vertices],np.float32)
xc=(V[:,0].min()+V[:,0].max())*.5
k=3072*1.0036/np.ptp(V[:,1])
def unwrap():
 me.uv_layers.new()
 bpy.ops.object.mode_set(mode='EDIT')
 bpy.ops.mesh.select_all(action='SELECT')
 bpy.ops.uv.smart_project(angle_limit=math.radians(60),island_margin=.0035,margin_method='ADD',area_weight=.2,correct_aspect=False)
 bpy.ops.object.mode_set(mode='OBJECT')
 uv=np.array([d.uv[:] for d in me.uv_layers.active.data],np.float32).reshape(-1,3,2)
 uv[:,:,1]=1-uv[:,:,1]
 return uv
def raster(P,w,h):
 # Batch triangles by screen bounding-box area. Positions are sampled at texel centres.
 lo=np.maximum(0,np.ceil(P.min(axis=1)-.5).astype(int))
 hi=np.minimum([w-1,h-1],np.floor(P.max(axis=1)-.5).astype(int))
 dims=hi-lo+1
 good=(dims>0).all(axis=1)
 area=dims.prod(axis=1)
 order=np.where(good)[0];order=order[area[order].argsort()]
 start=0
 while start<len(order):
  n=min(512,len(order)-start)
  while n>1 and area[order[start+n-1]]*n>180000:n=n//2
  ids=order[start:start+n];start+=n
  j=np.arange(area[ids[-1]])[None,:]
  x=lo[ids,0,None]+j%dims[ids,0,None]
  y=lo[ids,1,None]+j//dims[ids,0,None]
  a,b,c=P[ids].transpose(1,0,2)
  u,v=(b-a).T; q,r=(c-a).T
  det=u*r-v*q
  dx=x+.5-a[:,0,None];dy=y+.5-a[:,1,None]
  with np.errstate(divide='ignore',invalid='ignore'):
   B=(dx*r[:,None]-dy*q[:,None])/det[:,None]
   C=(dy*u[:,None]-dx*v[:,None])/det[:,None]
   A=1-B-C
   rows,cols=np.where((A>=0)&(B>=0)&(C>=0)&(j<area[ids,None])&(det[:,None]!=0))
  ij=rows,cols
  yield y[ij],x[ij],ids[rows],np.stack([A[ij],B[ij],C[ij]],1).astype('f')
def interp(a,f,b):
 return np.einsum('ij,ijk->ik',b,a[f])
def source(name):
 im=bpy.data.images.load(str((folder/('teacher-body-'+name+'.png')).resolve()))
 im.colorspace_settings.name='Non-Color'
 data=np.empty(3072*2048*4,'f');im.pixels.foreach_get(data)
 a=np.rint(data.reshape(3072,2048,4)[::-1,:,:3]*255).astype('uint8')
 bpy.data.images.remove(im)
 return a
front,back,left,right=map(source,['front','back','left','right'])
def extend(im):
 # Row-wise closest interior samples including the gap between legs. Reject grey antialiasing.
 ok=im.min(2)<205
 ok &= (im.min(2)<208)
 for axis in (0,1):
  ok &= np.roll(ok,3,axis)&np.roll(ok,-3,axis)
 x=np.arange(2048,dtype=np.int32)
 a=np.maximum.accumulate(np.where(ok,x,-5000),1)
 b=np.minimum.accumulate(np.where(ok,x,8000)[:,::-1],1)[:,::-1]
 return im[np.arange(3072)[:,None],np.where(x-a<=b-x,a,b).clip(0,2047)]
images=list(map(extend,[front,back,left,right]))
patch=front[905:980,300:550]
skin=np.median(patch[(patch[:,:,0]>190)&(patch[:,:,2]<130)],axis=0)
print('skin',skin,'projection',k,flush=True)
def smooth(x):
 x=np.clip(x,0,1)
 return x*x*(3-2*x)
def mix(a,b,w):return a+(b-a)*w[:,None]
def shade(pos,no,old=False):
 X,Y,Z=pos.T
 x=X-xc;ax=abs(x)
 row=np.rint(.9229*3072-(Y-V[:,1].min())*k).astype(int).clip(0,3071)
 col=np.rint(1024+x*k).astype(int).clip(0,2047)
 arm=(ax>np.interp(Y,[-1,-.2,-.15,.15,.25,.32,.5,.56,.61],[1,1,.39,.27,.205,.182,.19,.18,.14]))&(Y<.61)
 head=Y>.632
 if old:
  c=np.where((no[:,2]>0)[:,None],front[row,col],back[row,2047-col]).astype('f')
  c[head|arm]=skin
  return c
 # Pull the outside of the front vest in slightly so the welt pockets remain visible.
 fc=np.rint(1024+x*k*(1+.115*smooth((.34-Y)/.09)*smooth((Y-.105)/.06))).astype(int).clip(0,2047)
 # Clamp to the continuous navy panel instead of sampling the forearm across the gap.
 fc=np.where((Y>.115)&(Y<.36),(1024+np.sign(fc-1024)*(np.minimum(abs(fc-1024),210)+47*np.tanh(np.maximum(abs(fc-1024)-210,0)/47))).astype(int),fc)
 f=images[0][row,fc].astype('f')
 b=images[1][row,2047-col].astype('f')
 # Front/back split by depth rather than normal sign to avoid flipping on small folds.
 mid=np.interp(Y,[-1,-.93,-.86,-.65,-.3,0,.45,.65],[.02,.01,-.06,-.055,-.02,-.02,-.044,-.064])
 c=mix(b,f,smooth((Z-mid+.035)/.07))
 side=np.rint(1024+np.where(no[:,0]>0,-1,1)*(Z-mid)*k).astype(int).clip(0,2047)
 sc=np.where((no[:,0]>0)[:,None],images[2][row,side],images[3][row,side]).astype('f')
 weight=smooth((abs(no[:,0])-.48)/.45)*smooth((-.29-Y)/.08)
 c=mix(c,sc,weight)
 # Hand, forearm and rolled cloth use sampled solids, with a slanted cuff boundary.
 sleeve=arm & (Y>.23+.58*(ax-.34))
 vest=(~arm)&(Y>.29)&(ax>.123)&(Y<.58)
 c[vest & (c[:,0]>110)]=[63,54,72]
 c[(ax>.115)&(Y>.145)&(Y<.35)&(c[:,0]>130)]=[62,52,70]
 c[arm]=skin
 c[sleeve]=[232,194,164]
 # Neck skin above standing collar, cream inner placket.
 c[(Y>.594+.032*(ax/.09)**2+.014*(Z<-.055))&(ax<.106)]=skin
 c[head]=skin
 c[(Y>.61)&(ax>.079)&(Y<.632)&(ax>.105)]=[65,55,73]
 shoe=Y<(-.875-.032*np.clip((Z+.05)/.1,0,1))
 c[(Y<-.82)&~shoe]=skin
 c[shoe&(c[:,0]>164)]=[116,78,58]
 c[c.min(axis=1)>206]=[68,51,50]
 return c
def view(ang,size=540,atlas=None,old=False):
 w=int(size*.72)
 mat=np.array([[math.cos(ang),0,math.sin(ang)],[0,-1,0],[-math.sin(ang),0,math.cos(ang)]],dtype='f')
 p=(V-[xc,-.016,0])@mat.T
 xy=(p[:,:2]*size*.47+[w*.5,size*.5]).astype('f')
 zbuf=np.full((size,w),-100,'f')
 result=np.full((size,w,3),[31,42,57],'uint8')
 for y,x,f,b in raster(xy[F],w,size):
  z=interp(p[F[f]],np.arange(len(f)),b)[:,2].astype('f')
  np.maximum.at(zbuf,(y,x),z)
  sel=z==zbuf[y,x]
  y,x,f,b=y[sel],x[sel],f[sel],b[sel]
  if len(f)==0:continue
  pos=np.einsum('ij,ijk->ik',b,V[F[f]])
  no=np.einsum('ij,ijk->ik',b,norm[F[f]])
  if atlas is None:color=shade(pos,no,old)
  else:
   u,v=(interp(uv,f,b)*N).astype(int).clip(0,N-1).T
   color=atlas[v,u]
  lighting=.81+.23*np.maximum(0,(no@mat.T)@[-.35,-.55,.75])
  result[y,x]=np.clip(color*lighting[:,None],0,255)
 return result
angles=[0,math.pi,-math.pi/2]
def show(a):print('PREVIEW'+base64.b64encode(png(a)).decode()+'ENDPNG',flush=True)
uv=unwrap()
# Move triangles with overlapping texel centres into a reserved UV strip.
uv[:,:,1]*=.96
def overlap():
 ids=np.full((N,N),-1,'i')
 for y,x,f,b in raster(uv*N,N,N):np.maximum.at(ids,(y,x),f)
 bad=set()
 for y,x,f,b in raster(uv*N,N,N):bad.update(f[ids[y,x]!=f].tolist())
 return sorted(bad)
bad=overlap()
print('moved',len(bad))
if bad:
 side=min(24,int(np.sqrt(74*2000/len(bad)))-1)
 while (N//side)*(76//side)<len(bad):side-=1
 assert side>=9
 for j,i in enumerate(bad):
  origin=np.array([j%(N//side)*side+3,1970+j//(N//side)*side+3])
  tri=uv[i]-uv[i].min(axis=0)
  uv[i]=(origin+tri*(side-6)/max(tri.max(),1.e-9))/N
atlas=np.zeros((N,N,3),'uint8')
used=np.zeros((N,N),'uint8')
for y,x,f,b in raster(uv*N,N,N):
 pos=np.einsum('ij,ijk->ik',b,V[F[f]])
 no=np.einsum('ij,ijk->ik',b,norm[F[f]])
 atlas[y,x]=shade(pos,no).clip(0,255)
 np.add.at(used,(y,x),1)
print('coverage',np.mean(used>0),'overlap',np.sum(used>1),'gray',np.sum(np.all(atlas==230,2)),flush=True)
# Iterative neighbour bleed in texture space, leaving covered texels unchanged.
valid=used>0
for step in range(14):
 prev=valid.copy()
 for axis,sign in [(0,1),(1,1),(0,-1),(1,-1)]:
  fill=np.roll(prev,sign,axis)&~valid
  yy,xx=np.nonzero(fill)
  atlas[yy,xx]=atlas[(yy-sign*(axis==0))%N,(xx-sign*(axis==1))%N]
  valid[fill]=True
atlas[~valid]=[66,53,60]
from io_scene_fbx import encode_bin
root,ver=parse_fbx.parse(src)
ob=next(x for x in root.elems if x.id==b'Objects')
g=next(x for x in ob.elems if x.id==b'Geometry')
idx=g.elems[1].props[0]
tris=[(idx[i],idx[i+1],~idx[i+2]) for i in range(0,len(idx),3)]

# Transfer corner UVs in original polygon order, including the reversed duplicate dropped by Blender.
lookup={tuple(sorted(face)):i for i,face in enumerate(F)}
corners=[]
for tri in tris:
 i=lookup[tuple(sorted(tri))]
 order=list(F[i])
 corners.extend(uv[i,order.index(v)] for v in tri)
coords=np.array(corners,dtype='<f4')
def elem(parent,key,t='',*values):
 e=parse_fbx.FBXElem(key.encode(),list(values),bytearray(t.encode()),[])
 parent.elems.append(e)
 return e
UV=elem(g,'LayerElementUV','I',0)
elem(UV,'Version','I',101)
elem(UV,'Name','S',b'BodyUV')
elem(UV,'MappingInformationType','S',b'ByPolygonVertex')
elem(UV,'ReferenceInformationType','S',b'IndexToDirect')
flipped=coords.copy()
flipped[:,1]=1-flipped[:,1]
elem(UV,'UV','d',array('d',flipped.flatten().tolist()))
elem(UV,'UVIndex','i',array(idx.typecode,range(len(coords))))
mt=elem(g,'LayerElementMaterial','I',0)
elem(mt,'Version','I',101)
elem(mt,'Name','S',b'')
elem(mt,'MappingInformationType','S',b'AllSame')
elem(mt,'ReferenceInformationType','S',b'IndexToDirect')
elem(mt,'Materials','i',array(idx.typecode,[0]))
la=elem(g,'Layer','I',0)
elem(la,'Version','I',100)
for name in (b'LayerElementUV',b'LayerElementMaterial'):
 e=elem(la,'LayerElement')
 elem(e,'Type','S',name)
 elem(e,'TypedIndex','I',0)
defs=next(e for e in root.elems if e.id==b'Definitions')
links=next(e for e in root.elems if e.id==b'Connections')
mesh_id=next(x.props[0] for x in ob.elems if x.id==b'Model' and x.props[2]==b'Mesh')
mid,tid,vid=[max(x.props[0] for x in ob.elems)+i for i in (1,2,3)]
for kind in (b'Material',b'Texture',b'Video'):
 elem(elem(defs,'ObjectType','S',kind),'Count','I',1)
defs.elems[1].props[0]+=3
mat=elem(ob,'Material','LSS',mid,b'Body\x00\x01Material',b'')
elem(mat,'Version','I',102)
elem(mat,'ShadingModel','S',b'phong')
elem(elem(mat,'Properties70'),'P','SSSSDDD',b'DiffuseColor',b'Color',b'',b'A',1.,1.,1.)
texture=elem(ob,'Texture','LSS',tid,b'Body\x00\x01Texture',b'')
elem(texture,'Type','S',b'TextureVideoClip')
elem(texture,'Version','I',202)
elem(texture,'Media','S',b'Body\x00\x01Video')
video=elem(ob,'Video','LSS',vid,b'Body\x00\x01Video',b'Clip')
elem(video,'Type','S',b'Clip')
for item,key in [(texture,'FileName'),(video,'Filename')]:
 elem(item,key,'S',tex.name.encode())
 elem(item,'RelativeFilename','S',tex.name.encode())
elem(links,'C','SLL',b'OO',mid,mesh_id)
elem(links,'C','SLLS',b'OP',tid,mid,b'DiffuseColor')
elem(links,'C','SLL',b'OO',vid,tid)
def pack(e):
 out=encode_bin.FBXElem(e.id)
 types=dict(C='char',D='float64',d='float64_array',f='float32_array',I='int32',i='int32_array',L='int64',l='int64_array',R='bytes',S='string')
 for k,p in zip(e.props_type,e.props):getattr(out,'add_'+types[chr(k)])(p)
 out.elems=[pack(child) for child in e.elems]
 return out

payload=pack(root)
def export_files():
 write(tex,png(atlas))
 assert not fbx.exists()
 encode_bin.write(str(fbx),payload,ver)
 subprocess.run(['node','tools/blender/teacher_glb_013.mjs'],input=coords.tobytes()+norm[np.array(tris).ravel()].astype('<f4').tobytes(),check=True)
if '--preview' in sys.argv:
 show(np.hstack([view(a,600,atlas) for a in angles]))
else:
 if '--verify' not in sys.argv:export_files()
 def snap(obj):
  return (list(obj.vertex_groups.keys()),[(b.name,b.parent.name if b.parent else '') for b in obj.find_armature().data.bones],[(tuple(v.co),[(w.group,w.weight) for w in v.groups]) for v in obj.data.vertices])
 orig=snap(m)
 bpy.ops.wm.read_factory_settings(use_empty=True)
 bpy.ops.import_scene.fbx(filepath=str(fbx.resolve()),use_anim=False)
 ob2,=[o for o in bpy.context.scene.objects if o.type=='MESH']
 print('FBX',len(ob2.data.uv_layers),len(ob2.data.materials),len(ob2.vertex_groups),len(ob2.find_armature().data.bones))
 assert snap(ob2)==orig and ob2.data.uv_layers.active
 assert any(n.type=='TEX_IMAGE' and n.image and n.image.size[0]==2048 for n in ob2.data.materials[0].node_tree.nodes)
 bpy.ops.wm.read_factory_settings(use_empty=True)
 bpy.ops.import_scene.gltf(filepath=str(glb.resolve()),import_pack_images=True)
 mesh=max((o for o in bpy.context.scene.objects if o.type=='MESH'),key=lambda o:len(o.data.polygons))
 node=next(n for n in mesh.data.materials[0].node_tree.nodes if n.type=='TEX_IMAGE')
 print('GLB',len(mesh.data.polygons),len(mesh.data.vertices),list(node.image.size),flush=True)
 assert list(node.image.size)==[2048,2048]
 node.image.colorspace_settings.name='Non-Color'
 pixels=np.empty(N*N*4,'f');node.image.pixels.foreach_get(pixels)
 decoded=np.rint(pixels.reshape(N,N,4)[::-1,:,:3]*255).astype('uint8')
 assert np.array_equal(decoded,atlas)
 if not pic.exists():
  # Orthographic CPU z-buffer. Left = uncorrected image projection, right = decoded baked color.
  panels=[]
  for a in angles:
   panels.append(np.hstack([view(a,1120,old=True),view(a,1120,decoded)]))
  write(pic,png(np.vstack(panels)))
 print('verified',flush=True)

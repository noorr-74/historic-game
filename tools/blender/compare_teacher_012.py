import bpy,os,math
from mathutils import Vector,Matrix
out=os.path.abspath('design/proposals/models/teacher-clean-compare.png')
assert not os.path.exists(out)
bpy.ops.wm.read_factory_settings(use_empty=True)
s=bpy.context.scene
s.render.engine='CYCLES'
s.cycles.device='CPU'
s.cycles.samples=4
s.cycles.use_denoising=True
s.render.resolution_x=1800
s.render.resolution_y=3600
s.render.resolution_percentage=100
s.render.image_settings.file_format='PNG'
s.render.filepath=out
s.world=bpy.data.worlds.new('Studio')
s.world.color=(.048,.064,.095)
def label(text,x,z,size):
 bpy.ops.object.text_add(location=(x,-1,z),rotation=(math.pi/2,0,0))
 obj=bpy.context.object
 obj.data.body=text
 obj.data.size=size
 obj.data.align_x='CENTER'
 obj.data.align_y='CENTER'
 mat=bpy.data.materials.new(text);mat.use_nodes=True
 nodes=mat.node_tree.nodes
 em=nodes.new('ShaderNodeEmission');em.inputs[0].default_value=(.65,.86,1,1)
 mat.node_tree.links.new(em.outputs[0],nodes['Material Output'].inputs[0])
 obj.data.materials.append(mat)
for row,path in enumerate(['public/assets/models/teacher/teacher.fbx','design/proposals/models/teacher-clean.fbx']):
 bpy.ops.import_scene.fbx(filepath=os.path.abspath(path),use_anim=False)
 obj=next(o for o in s.objects if o.type=='MESH' and o.parent)
 data=obj.data
 bpy.data.objects.remove(obj,do_unlink=True)
 for col,ang in enumerate([0,90,180]):
  x=(row-.5)*1.76;z=2.36*(1-col)
  o=bpy.data.objects.new('Surface',data);s.collection.objects.link(o)
  o.matrix_world=Matrix.Translation((x,0,z)) @ Matrix.Rotation(math.radians(ang),4,'Z') @ Matrix.Rotation(math.pi/2,4,'X') @ Matrix.Translation((.015,0,0))
  label(('ORIGINAL','CLEAN')[row]+'   /   '+('FRONT','SIDE','BACK')[col],x,z+1.084,.084)
for loc,energy in [((-4,-5,6),2.2),((4,-4,2),1.05),((2,2,5),1.65)]:
 bpy.ops.object.light_add(type='SUN',location=loc)
 lamp=bpy.context.object;lamp.data.energy=energy;lamp.data.angle=.22;lamp.data.use_shadow=False
 lamp.rotation_euler=(-Vector(loc)).to_track_quat('-Z','Y').to_euler()
bpy.ops.object.camera_add(location=(0,-10,.04),rotation=(math.pi/2,0,0))
s.camera=bpy.context.object;s.camera.data.type='ORTHO';s.camera.data.ortho_scale=7.16
bpy.ops.render.render(write_still=True)

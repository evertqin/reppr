"""Generate scene.blend from original, project-local geometry in Blender 4.5 LTS."""
from pathlib import Path
from math import cos, sin, tau, pi
import bpy
from mathutils import Vector, Matrix

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 8
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 2
scene.cycles.use_animated_seed = False
scene.render.use_persistent_data = True
scene.render.resolution_x = scene.render.resolution_y = 720
scene.render.resolution_percentage = 100
scene.render.fps = 30
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGB'
scene.render.image_settings.compression = 12
scene.world = bpy.data.worlds.new('Studio')
scene.world.color = (.33, .38, .48)
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'


def material(name, color, metallic=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = .48
    m.diffuse_color = (*color, 1)
    return m


skin = material('Clay', (.48, .225, .115))
hair = material('Espresso', (.025, .013, .012))
navy = material('Ink', (.018, .034, .069))
denim = material('Slate', (.05, .092, .16))
teal = material('Teal', (.009, .37, .39))
mint = material('Mint', (.26, .95, .71))
sole = material('Chalk', (.88, .92, .95))
iron = material('Rubber', (.018, .022, .036))
metal = material('Chrome', (.53, .64, .73), .68)
orange = material('Tangerine', (1, .24, .023))
wall = material('Backdrop', (.29, .36, .46))

# In rest pose both arms point down. Mesh pieces attach rigidly to the bones.
bpy.ops.object.armature_add(enter_editmode=True)
rig = bpy.context.object
rig.name = 'Trainer'
rig.show_in_front = True
bones = rig.data.edit_bones
spine = bones[0]
spine.name = 'spine'
spine.head, spine.tail = (0, 0, .92), (0, 0, 1.46)
for sign, side in [(-1, 'R'), (1, 'L')]:
    upper = bones.new('upper.' + side)
    upper.head = (sign * .23, 0, 1.46)
    upper.tail = (sign * .23, 0, 1.14)
    upper.parent = spine
    fore = bones.new('fore.' + side)
    fore.head = upper.tail
    fore.tail = (sign * .23, 0, .79)
    fore.parent, fore.use_connect = upper, True
    thigh = bones.new('thigh.' + side)
    thigh.head, thigh.tail = (sign*.105, 0, .93), (sign*.133, -.02, .53)
    shin = bones.new('shin.' + side)
    shin.head, shin.tail = thigh.tail, (sign*.158, 0, .10)
    shin.parent, shin.use_connect = thigh, True
bpy.ops.object.mode_set(mode='OBJECT')
bpy.context.view_layer.update()


def attach(obj, name, mat, bone):
    obj.name = name
    obj.data.materials.append(mat)
    for poly in obj.data.polygons:
        poly.use_smooth = True
    if bone:
        bpy.context.view_layer.update()
        world = obj.matrix_world.copy()
        obj.parent, obj.parent_type, obj.parent_bone = rig, 'BONE', bone
        obj.matrix_world = world
    return obj


def oval(name, point, radii, mat, bone='spine'):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=18, location=point)
    obj = bpy.context.object
    obj.scale = radii
    return attach(obj, name, mat, bone)


def contour(name, rows, mat, bone='spine'):
    vertices, faces = [], []
    n = 32
    for i, (x, y, z, rx, ry) in enumerate(rows):
        for j in range(n):
            a = tau*j/n
            vertices.append((x+rx*cos(a), y+ry*sin(a), z))
            if i:
                k, h = i*n+j, i*n+(j+1)%n
                faces.append((k-n, h-n, h, k))
    faces += [tuple(reversed(range(n))), tuple(range(len(vertices)-n, len(vertices)))]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    obj.modifiers.new('Smooth contours', 'SUBSURF').render_levels = 2
    return attach(obj, name, mat, bone)


def band(name, xyz, radius, length, mat, bone, axis='Z'):
    rot = {'Z':(0,0,0), 'X':(0,pi/2,0), 'Y':(pi/2,0,0)}[axis]
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=radius, depth=length,
                                       location=xyz, rotation=rot)
    obj = bpy.context.object
    bevel = obj.modifiers.new('Rounded edges', 'BEVEL')
    bevel.width = min(.006, length*.25)
    bevel.segments = 3
    obj.modifiers.new('Normals', 'WEIGHTED_NORMAL')
    return attach(obj, name, mat, bone)


# Tapered compression shirt and stylized head.
contour('Jersey', [(0,0,z,x,y) for z,x,y in [
    (.975,.16,.102),(.99,.164,.115),(1.09,.145,.103),(1.21,.154,.109),
    (1.37,.229,.15),(1.47,.226,.125),(1.51,.185,.086),(1.55,.075,.07)]], teal)
band('Collar', (0,0,1.534), .088, .024, navy, 'spine')
band('Neck', (0,0,1.565), .063, .12, skin, 'spine')
contour('Face', [(0,y,z,x,r) for y,z,x,r in [
    (-.042,1.585,.044,.044),(-.034,1.615,.078,.085),(-.009,1.69,.094,.116),
    (0,1.76,.092,.108),(0,1.812,.07,.07)]], skin)
oval('Hair', (0,.016,1.771), (.104,.118,.074), hair)
oval('Hair back', (0,.063,1.718), (.095,.063,.095), hair)
oval('Fringe', (-.026,-.060,1.779), (.08,.054,.045), hair)
oval('Nose', (0,-.115,1.672), (.014,.021,.02), skin)
oval('Smile', (0,-.122,1.64), (.02,.003,.002), hair)
oval('Shorts', (0,0,.958), (.179,.123,.129), navy)
for s, side in [(-1,'R'),(1,'L')]:
    oval('Ear', (s*.091,.001,1.681), (.016,.022,.032), skin)
    oval('Eye', (s*.036,-.111,1.696), (.006,.006,.01), hair)
    oval('Brow', (s*.036,-.107,1.716), (.019,.006,.004), hair)
    thigh, shin = 'thigh.'+side, 'shin.'+side
    contour('Tights', [(s*x,y,z,rx,ry) for x,y,z,rx,ry in [
        (.134,-.02,.49,.059,.06),(.134,-.02,.55,.066,.068),
        (.125,-.013,.65,.082,.09),(.108,0,.85,.092,.103),(.099,0,.96,.08,.09)]], denim, thigh)
    contour('Shorts', [(s*x,0,z,rx,ry) for x,z,rx,ry in [
        (.123,.704,.091,.116),(.122,.715,.094,.115),
        (.102,.88,.102,.132),(.092,.963,.103,.126),(.092,.999,.091,.107)]], navy, thigh)
    contour('Calf', [(s*x,y,z,rx,ry) for x,y,z,rx,ry in [
        (.158,0,.09,.04,.043),(.155,0,.21,.04,.042),(.147,.024,.38,.067,.076),
        (.135,-.016,.48,.059,.062),(.133,-.019,.56,.064,.065)]], denim, shin)
    band('Sock', (s*.156,0,.145), .048,.111,sole,shin)
    band('Sock stripe', (s*.156,0,.182), .049,.014,teal,shin)
    oval('Trainer', (s*.158,-.056,.069), (.071,.149,.06), navy, shin)
    oval('Toe cap', (s*.158,-.141,.052), (.072,.081,.037),teal,shin)
    contour('Sole', [(s*.158,-.066,z,x,y) for z,x,y in [
        (0,.064,.135),(0,.076,.157),(.032,.08,.159),(.047,.071,.154)]],sole,shin)
    for j in range(3):
        oval('Laces', (s*.158,-.082-j*.018,.124-j*.006), (.039,.005,.005), sole, shin)

    upper, fore, x = 'upper.'+side, 'fore.'+side, s*.23
    oval('Deltoid', (x,0,1.444), (.084,.092,.092),teal,upper)
    contour('Sleeve',[(x,0,z,r,r+.006) for z,r in [
        (1.316,.067),(1.32,.076),(1.435,.087),(1.475,.081)]],teal,upper)
    band('Sleeve stripe',(x,0,1.334),.081,.018,mint,upper)
    contour('Upper arm',[(x,y,z,r,r+.006) for y,z,r in [
        (0,1.107,.037),(0,1.147,.048),(-.006,1.24,.069),(0,1.338,.065)]],skin,upper)
    oval('Elbow',(x,0,1.14),(.048,.052,.049),skin,fore)
    contour('Forearm',[(x,0,z,r,r+.003) for z,r in [
        (.808,.032),(.877,.033),(1.016,.057),(1.088,.058),(1.16,.042)]],skin,fore)
    band('Wrist wrap',(x,0,.878),.04,.054,navy,fore)
    band('Wrist piping',(x,0,.86),.041,.008,mint,fore)
    oval('Grip.'+side,(x,0,.79),(.046,.048,.062),skin,fore)


def dumbbell(prefix, side, axis, center, offset):
    bone = 'fore.'+side
    for d,r,w,mat in [(0,.015,offset*2,metal), (offset,.079,.047,iron),
                      (offset+.025,.074,.01,orange),(offset+.036,.065,.014,iron),
                      (offset+.047,.023,.012,metal)]:
        for k in ([-1,1] if d else [0]):
            p = Vector(center)+Vector((1,0,0) if axis=='X' else (0,1,0))*k*d
            band(prefix, p, r, w, mat, bone, axis)


for s, side in [(-1,'R'),(1,'L')]:
    for name, axis in [('Raise','Y'),('Curl','X')]:
        dumbbell(name,side,axis,(s*.23,0,.79),.091)
dumbbell('Shared','R','X',(-.17,0,.79),.127)
# Counter the right forearm inward angle to keep the shared bar horizontal.
from math import asin, radians
hand = Matrix.Translation((-.23,0,.79))
inward = asin((.23 - .32*sin(radians(16)) - .06)/.35)
correction = hand @ Matrix.Rotation(inward,4,'Y') @ hand.inverted()
bpy.context.view_layer.update()
for obj in scene.objects:
    if obj.name.startswith('Shared'):
        obj.matrix_world = correction @ obj.matrix_world

bpy.ops.mesh.primitive_plane_add(size=50)
attach(bpy.context.object,'Ground',wall,None)
bpy.ops.object.camera_add()
scene.camera = camera = bpy.context.object
camera.data.type = 'ORTHO'
camera.data.ortho_scale = 2.24
camera.location = (0,-6,1.49)
camera.rotation_euler = (Vector((0,0,.92))-camera.location).to_track_quat('-Z','Y').to_euler()
for label, pos, power, size, color in [
    ('Key',(-2,-3,4),310,3,(1,.913,.846)),
    ('Edge',(1.5,1.9,3.2),390,2,(.72,.87,1)),
    ('Fill',(2,-2,2),122,2.6,(.84,.93,1))]:
    bpy.ops.object.light_add(type='AREA',location=pos)
    light = bpy.context.object
    light.name = label
    light.data.energy,light.data.size,light.data.color = power,size,color
    light.rotation_euler = (Vector((0,0,1))-light.location).to_track_quat('-Z','Y').to_euler()
for obj in scene.objects:
    if obj.name.startswith(('Shared','Curl')):
        obj.hide_viewport = obj.hide_render = True
scene.render.filepath = '//../../work/demos/'
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(Path(__file__).with_name('scene.blend')), compress=True)


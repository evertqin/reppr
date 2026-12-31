"""Run from the repository root with Blender in background mode."""
from pathlib import Path
from math import sin, cos, radians, pi, asin, degrees
import argparse
import json
import sys
import bpy
from mathutils import Matrix, Vector
from bpy_extras.object_utils import world_to_camera_view

actions = json.loads(Path(__file__).with_name('actions.json').read_text())
parser = argparse.ArgumentParser()
parser.add_argument('--preset', choices=['pilot'], required=True)
parser.add_argument('--exercise', choices=[a['exerciseId'] for a in actions])
parser.add_argument('--poses', action='store_true')
args = parser.parse_args(sys.argv[sys.argv.index('--')+1:])
scene = bpy.context.scene
rig = scene.objects['Trainer']
prefs = bpy.context.preferences.addons['cycles'].preferences
for backend in ['OPTIX', 'CUDA']:
    if backend not in [b[0] for b in prefs.get_device_types(bpy.context)]:
        continue
    prefs.compute_device_type = backend
    prefs.refresh_devices()
    if any(d.type == backend for d in prefs.devices):
        for d in prefs.devices:
            d.use = d.type == backend
        scene.cycles.device = 'GPU'
        scene.cycles.denoiser = 'OPTIX' if backend == 'OPTIX' else 'OPENIMAGEDENOISE'
        print('Rendering with', backend)
        break


def rx(angle):
    return Matrix.Rotation(radians(angle), 4, 'X')


def ry(angle):
    return Matrix.Rotation(radians(angle), 4, 'Y')


def pose(prefix, f, hold):
    # Eased lift, short pause, eased descent. The last pose closes the
    # joint curves but is deliberately excluded from the encoded frames.
    phase = min(1., min(f, 1-f)*2/(1-hold))
    u = .5-.5*cos(pi*phase)
    for side, sign in [('L',1), ('R',-1)]:
        arm = rig.pose.bones['upper.'+side]
        fore = rig.pose.bones['fore.'+side]
        if prefix == 'Raise':
            a = 8 + 82*u
            upper = ry(-sign*a)
            lower = upper @ rx(-14) @ ry(sign*6*u)
        elif prefix == 'Curl':
            upper = ry(-sign*10)
            lower = rx(-12-125*u) @ ry(-sign*9)
        else:
            upper = rx(157) @ ry(sign*16)
            lower = rx(48+116*u) @ ry(sign*degrees(asin((.23-.32*sin(radians(16))-.06)/.35)))
        arm.matrix = Matrix.Translation(arm.bone.head_local) @ upper @ arm.bone.matrix_local.to_3x3().to_4x4()
        bpy.context.view_layer.update()
        fore.matrix = Matrix.Translation(arm.tail) @ lower @ fore.bone.matrix_local.to_3x3().to_4x4()
        for bone in [arm,fore]:
            bone.keyframe_insert('rotation_quaternion')
            bone.keyframe_insert('location')
            bone.keyframe_insert('scale')
    bpy.context.view_layer.update()


def render(action):
    prefix = {'heavy-dumbbell-lateral-raise':'Raise','overhead-tricep-extension':'Shared',
              'dumbbell-curl':'Curl'}[action['exerciseId']]
    output = (Path('work/demos') / ('poses' if args.poses else 'frames') / action['exerciseId']).resolve()
    output.mkdir(parents=True, exist_ok=True)
    rig.animation_data_clear()
    for obj in scene.objects:
        if obj.name.startswith(('Raise','Curl','Shared')):
            obj.hide_viewport = obj.hide_render = not obj.name.startswith(prefix)
    angle = radians(action['azimuth'])
    target = Vector((0,0,action['height']))
    camera = scene.camera
    camera.location = target + Vector((6*sin(angle), -6*cos(angle), .59))
    camera.rotation_euler = (target-camera.location).to_track_quat('-Z','Y').to_euler()
    camera.data.ortho_scale = action['span']
    scene.frame_start = 1
    scene.frame_end = count = action['seconds']*scene.render.fps
    for i in range(count+1):
        scene.frame_set(i+1)
        pose(prefix, i/count, action['hold'])
    rig.animation_data.action.name = action['exerciseId']
    metrics = []
    meshes = [o for o in scene.objects if o.type=='MESH' and o.name!='Ground' and not o.hide_render]
    for i in range(count+1):
        scene.frame_set(i+1)
        bones = rig.pose.bones
        points = [world_to_camera_view(scene,camera,o.matrix_world @ Vector(p))
                  for o in meshes for p in o.bound_box]
        margin = min(min(p.x,1-p.x,p.y,1-p.y) for p in points)
        hands = [scene.objects['Grip.'+s].matrix_world.translation for s in 'RL']
        center = scene.objects[prefix].matrix_world.translation
        if prefix=='Shared':
            grip = max((center+Vector((s*.06,0,0))-hand).length for s,hand in zip([-1,1],hands))
        else:
            grip = max((center-hands[0]).length,(scene.objects[prefix+'.009'].matrix_world.translation-hands[1]).length)
        metrics.append(dict(margin=margin,grip=grip,
            joints={b.name: [*b.head,*b.tail,*b.matrix.to_quaternion()] for b in bones}))
    (output/'joints.json').write_text(json.dumps(metrics))
    print(action['exerciseId'], 'margin',min(m['margin'] for m in metrics),
          'grip',max(m['grip'] for m in metrics),flush=True)
    if args.poses:
        for i in [0,count//4,count//2,3*count//4]:
            scene.frame_set(i+1)
            scene.render.filepath = str(output/f'{i+1:04}.png')
            bpy.ops.render.render(write_still=True)
    else:
        if any(m['margin'] < .05 or m['grip'] > .001 for m in metrics):
            raise ValueError('Fix frame margin or grip before rendering')
        scene.render.filepath = str(output/'####')
        bpy.ops.render.render(animation=True)


for action in actions:
    if args.exercise in (None, action['exerciseId']):
        render(action)




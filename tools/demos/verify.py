"""Check the local Blender pilot and save decoded contact sheets for human review."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import subprocess

from PIL import Image, ImageChops, ImageStat

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / 'work/demos'
OUT = ROOT / 'work/reppr-tv/render'
PILOT = {'heavy-dumbbell-lateral-raise': ('each', 120),
         'overhead-tricep-extension': ('single', 90), 'dumbbell-curl': ('each', 90)}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def checked_file(pack, meta, directory, suffix):
    digest = meta['sha256']
    require(len(digest) == 64 and all(c in '0123456789abcdef' for c in digest), 'invalid hash')
    require(meta['path'] == f'{directory}/{digest}.{suffix}', 'invalid asset path')
    path = pack / meta['path']
    require(path.resolve().is_relative_to(pack.resolve()), 'external asset')
    require(path.stat().st_size == meta['bytes'], 'incorrect length')
    require(hashlib.sha256(path.read_bytes()).hexdigest() == digest, 'incorrect digest')
    return path


def geometry(name, count):
    samples = json.loads((WORK / 'frames' / name / 'joints.json').read_text())
    require(len(samples) == count+1, 'missing endpoint')
    margin = min(f['margin'] for f in samples)
    grip = max(f['grip'] for f in samples)
    require(margin >= .05 and grip < .001, 'unsafe crop or grip drift')
    distance, angle = 0., 0.
    for bone, a in samples[0]['joints'].items():
        b = samples[-1]['joints'][bone]
        distance = max(distance, math.dist(a[:3],b[:3]), math.dist(a[3:6],b[3:6]))
        dot = sum(x*y for x,y in zip(a[6:],b[6:])) / (math.hypot(*a[6:])*math.hypot(*b[6:]))
        angle = max(angle, math.degrees(2*math.acos(min(1,abs(dot)))))
        if bone.startswith(('spine','thigh','shin')):
            require(all(a == sample['joints'][bone] for sample in samples), 'moving torso or leg')
    require(distance <= .001 and angle <= 1, 'joint seam')
    def movement(a,b):
        return max(math.dist(joint[3:6], b['joints'][key][3:6])
                   for key,joint in a['joints'].items())
    max_step = max(movement(a,b) for a,b in zip(samples[:-2], samples[1:-1]))
    seam_step = movement(samples[-2],samples[0])
    require(0 < max_step and seam_step <= max_step, 'rig motion discontinuity')
    return dict(minMargin=margin,maxGripErrorMm=grip*1000,
                maxStepMm=max_step*1000, seamStepMm=seam_step*1000,
                endpointErrorMm=distance*1000,endpointErrorDegrees=angle)


def difference(a,b):
    return ImageStat.Stat(ImageChops.difference(a,b)).mean[0]


def check(pack, item, sheet, row):
    name = item['exerciseId']
    variant, count = PILOT[name]
    require((item['variant'],item['equipment'],item['side']) ==
            (variant,'dumbbells','both'), 'wrong variant')
    require((item['frames'],item['width'],item['height'],item['durationMs']) ==
            (count,720,720,count*1000//30), 'wrong clip metadata')
    report = geometry(name,count)
    video = checked_file(pack,item['video'],'videos','mp4')
    poster = checked_file(pack,item['poster'],'thumbnails','png')
    require(video.stat().st_size <= 1.5*1024**2,'clip too large')
    raw = video.read_bytes()
    require(0 < raw.find(b'moov') < raw.find(b'mdat'), 'missing fast start')
    with Image.open(poster) as p:
        require(p.format == 'PNG' and p.size == (720,720), 'wrong poster')
        p.verify()
    probe = json.loads(subprocess.check_output(['ffprobe','-v','error','-count_frames',
                       '-show_streams','-of','json',video]))
    stream, = probe['streams']
    expected = dict(codec_name='h264',codec_type='video',pix_fmt='yuv420p',width=720,height=720,
                    sample_aspect_ratio='1:1',r_frame_rate='30/1',avg_frame_rate='30/1',
                    nb_read_frames=str(count))
    require(all(stream[k] == value for k,value in expected.items()), 'invalid video stream')
    require(abs(float(stream['duration'])-count/30) < .001, 'duration')
    timestamps = subprocess.check_output(['ffprobe','-v','error','-show_entries',
                 'frame=best_effort_timestamp_time','-of','json',video])
    for i, frame in enumerate(json.loads(timestamps)['frames']):
        require(abs(float(frame['best_effort_timestamp_time']) - i/30) <= .000001,
                'nonuniform frame timing')
    frames = subprocess.check_output(['ffmpeg','-v','error','-xerror','-i',video,
                                      '-f','rawvideo','-pix_fmt','rgb24','-'])
    size = 720*720*3
    require(len(frames) == size*count, 'decoded frame count')
    selected = [0,count//4,count//2,3*count//4,count-2,count-1,0,1]
    changes = []
    for i in range(count):
        rgb = Image.frombytes('RGB',(720,720),frames[i*size:(i+1)*size])
        if i in selected:
            for col,index in enumerate(selected):
                if index == i:
                    sheet.paste(rgb.resize((256,256)),(256*col,256*row))
        if i == count//2:
            require(difference(rgb.convert('L'), Image.open(poster).convert('L')) < 4,
                    'poster does not match the top pose')
        gray = rgb.convert('L')
        if i:
            changes.append(difference(previous,gray))
        else:
            first = gray
        previous = gray
    seam = difference(previous,first)
    require(0 < max(changes) and seam <= max(changes), 'excessive loop seam or static clip')
    return dict(**report, stream=stream, seamMeanLumaDelta=seam, maxMeanLumaDelta=max(changes))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--preset', required=True, choices=['pilot'])
    pack = WORK / parser.parse_args().preset
    manifest = json.loads((pack/'manifest.json').read_text())
    require(manifest['schemaVersion']==1 and manifest['version'], 'unsupported version')
    rows = manifest['entries']
    ids = [e['exerciseId'] for e in rows]
    require(rows and len(ids)==len(set(ids)) and set(ids)<=PILOT.keys(), 'duplicate or unknown ID')
    total = sum(e[key]['bytes'] for e in rows for key in ['poster','video'])
    require(total <= 5*1024**2, 'pack too large')
    sheet = Image.new('RGB',(8*256,len(rows)*256))
    reports = {item['exerciseId']:check(pack,item,sheet,row) for row,item in enumerate(rows)}
    OUT.mkdir(parents=True,exist_ok=True)
    sheet.save(OUT/'poses.png')
    (OUT/'probe.json').write_text(json.dumps(reports,indent=2))
    (OUT/'manifest.json').write_bytes((pack/'manifest.json').read_bytes())
    print(f'PASS: {len(rows)} verified media pairs, {total} bytes. Inspect {OUT / "poses.png"}')


if __name__ == '__main__':
    main()

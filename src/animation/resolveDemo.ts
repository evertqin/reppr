import type { Exercise } from '../domain/types';
import { SEED_EXERCISES } from '../data/exercises.seed';

export interface DemoFile { path: string; bytes: number; sha256: string }
export interface DemoEntry {
  exerciseId: string;
  variant: 'single' | 'each';
  equipment: 'dumbbells';
  side: 'both' | 'left' | 'right';
  width: number;
  height: number;
  durationMs: number;
  frames: number;
  video: DemoFile;
  poster: DemoFile;
}
export interface DemoManifest { schemaVersion: 1; version: string; entries: DemoEntry[] }

export const demoKey = (e: Pick<DemoEntry,'exerciseId'|'variant'|'equipment'|'side'>) =>
  [e.exerciseId, e.variant, e.equipment, e.side].join('/');

const single = new Set(['offset-hold-march','goblet-squat','overhead-tricep-extension','pause-dumbbell-pullover',
  'plank-drag-through','alternating-db-standing-crunch','single-arm-neutral-grip-row',
  'single-arm-front-raise','single-arm-lateral-raise','single-arm-bent-arm-raise',
  'single-arm-dumbbell-chest-press','single-arm-hammer-curl','single-arm-oh-tricep-extension',
  'split-stance-rdl-rotational-row','dumbbell-hip-thrust']);

export function defaultVariant(exerciseId:string) {
  return single.has(exerciseId) ? 'single' : 'each';
}

function validFile(file:DemoFile, video:boolean) {
  return file && Object.keys(file).length===3 && typeof file.sha256==='string' &&
    /^[a-f0-9]{64}$/.test(file.sha256) &&
    file.path === (video ? `videos/${file.sha256}.mp4` : `thumbnails/${file.sha256}.png`) &&
    Number.isSafeInteger(file.bytes) && file.bytes>0 && file.bytes<=1.5*1024*1024;
}

export function parseManifest(data:unknown):DemoManifest {
  const m=data as DemoManifest;
  if(!m || Object.keys(m).length!==3 || m.schemaVersion!==1 || typeof m.version!=='string' ||
      !/^[a-zA-Z0-9._-]{1,80}$/.test(m.version) || !Array.isArray(m.entries)) throw Error('Invalid demo manifest');
  const seen=new Set<string>();
  let bytes=0;
  for(const e of m.entries){
    const ex=SEED_EXERCISES.find(x=>x.id===e?.exerciseId);
    if(!ex || Object.keys(e).length!==10 || ex.equipment.length!==1 || ex.equipment[0]!==e.equipment ||
       e.equipment!=='dumbbells' || e.variant!==defaultVariant(ex.id) ||
       !(ex.unilateral ? e.side==='left'||e.side==='right' : e.side==='both') ||
       e.durationMs!==ex.tempoSecPerRep*1000 || e.frames!==ex.tempoSecPerRep*30 ||
       ![540,720].includes(e.width) || e.width!==e.height ||
       !validFile(e.video,true) || !validFile(e.poster,false) || seen.has(demoKey(e))) throw Error('Invalid or duplicate demo entry');
    seen.add(demoKey(e));
    bytes+=e.video.bytes+e.poster.bytes;
  }
  if(bytes>5*1024*1024) throw Error('Demo pilot exceeds 5 MiB');
  return m;
}

export function resolveDemo(manifest:DemoManifest|undefined, exercise:Exercise|undefined,
  side?:'right'|'left', variant?:DemoEntry['variant']) {
  if(!manifest || !exercise || exercise.equipment.length!==1) return;
  return manifest.entries.find(e=>e.exerciseId===exercise.id && e.equipment===exercise.equipment[0] &&
    e.variant===(variant??defaultVariant(exercise.id)) && e.side===(side??'both') &&
    e.durationMs===exercise.tempoSecPerRep*1000);
}

export const demoUrl = (path:string) => `${import.meta.env.BASE_URL}demos/${path}`;

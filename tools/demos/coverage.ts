import { readFileSync } from 'node:fs';
import { EXERCISE_BY_ID } from '../../src/data/exercises';
import { ARM_FOCUS } from '../../src/features/program/armFocus';
import { HYPERTROPHY_PROGRAM, type ProgramDefinition } from '../../src/features/program/model';
import { CHEST_ARMS_DAYS, CHEST_ARMS_WEEKS } from '../../src/features/program/chestArms';
import { CHEST_ARMS_ID } from '../../src/domain/timing';

// Scheduled pair movements only; warm-up, finish and cool-down are guidance.
const CHEST_ARMS_COVERAGE: ProgramDefinition = {
  id: CHEST_ARMS_ID, name: '12-Week Chest & Arms', weeks: CHEST_ARMS_WEEKS, dumbbellMaxLb: 50, weightStepLb: 5,
  primaryDaysPerWeek: CHEST_ARMS_DAYS.length, phases: [],
  days: CHEST_ARMS_DAYS.map((day) => ({
    id: day.id, label: day.label, kind: 'primary', estimatedDurationMin: 40, focus: day.focus,
    exercises: day.pairs.flatMap((pair) => pair.moves.map((move) => ({
      exerciseId: move.exerciseId, sets: 1, repRange: move.repRange ?? { min: 1, max: 1 },
      startWeightLb: move.startWeightLb ?? 0, restSec: pair.roundRestSec, loadUnit: move.loadUnit,
    }))),
  })),
};
import { defaultVariant, parseManifest, resolveDemo, type DemoManifest } from '../../src/animation/resolveDemo';

export function coverage(manifest: DemoManifest) {
  const matrix=new Map<string,{id:string;equipment:string;variant:string;side:string;
    kind:'video'|'svg'|'instructions';appearances:number;firstDay:number;programs:string[]}>();
  for(const program of [ARM_FOCUS,HYPERTROPHY_PROGRAM,CHEST_ARMS_COVERAGE]){
    program.days.forEach((day,index)=>{
      for(const item of day.exercises){
        const ex=EXERCISE_BY_ID.get(item.exerciseId);
        if(!ex)throw Error('Missing '+item.exerciseId);
        const equipment=ex.equipment.join('+');
        const variant=ex.equipment.includes('dumbbells')?item.loadUnit??defaultVariant(ex.id):ex.equipment.includes('bands')?'band':'bodyweight';
        for(const side of ex.unilateral ? ['right','left'] as const : [undefined]){
          const key=[ex.id,equipment,variant,side].join('/');
          const video=resolveDemo(manifest,ex,side,item.loadUnit);
          const svg=['dumbbell-curl','standing-dumbbell-shoulder-press','goblet-squat','reverse-lunge','jumping-jack'].includes(ex.id);
          const row=matrix.get(key)??{id:ex.id,equipment,variant,side:side??'both',
            kind:video?'video':svg?'svg':'instructions',appearances:0,
            firstDay:index+1,programs:[] as string[]};
          row.appearances+=day.kind==='primary'?program.weeks:0;
          if(!row.programs.includes(program.id))row.programs.push(program.id);
          matrix.set(key,row);
        }
      }
    });
  }
  const rows=[...matrix.values()].sort((a,b)=>b.appearances-a.appearances||a.firstDay-b.firstDay);
  return {movements:new Set(rows.map(r=>r.id)).size,variants:rows.length,
    video:rows.filter(r=>r.kind==='video').length, stillOnly:0, svg:rows.filter(r=>r.kind==='svg').length,
    instructions:rows.filter(r=>r.kind==='instructions').length,rows};
}
if(!process.env.VITEST) {
  const pack=parseManifest(JSON.parse(readFileSync('public/demos/manifest.json','utf8')));
  console.log(JSON.stringify(coverage(pack),null,2));
}

// Run with vite-node so the catalog uses the same bundled enrichments as the web player.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { EXERCISE_BY_ID } from '../src/data/exercises';
import { ARM_FOCUS, armSession, defaults } from '../src/features/program/armFocus';
import { starter, fromJSON } from '../src/features/program/programExchange';
import type { ProgramSessionLog } from '../src/features/program/model';
import { readFileSync } from 'node:fs';
import { buildSteps } from '../src/features/player/machine';

function write(folder: string, name: string, data: unknown) {
  const directory = join('android/app/src', folder);
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, name), JSON.stringify(data, null, 2) + '\n');
}

const days = ARM_FOCUS.days.map((day, cursor) => {
  const session = armSession(cursor, [], defaults, EXERCISE_BY_ID)!;
  const steps = buildSteps(session.plan, EXERCISE_BY_ID);
  const items = steps.flatMap((s, i) => {
    if (s.kind !== 'work') return [];
    const exercise = EXERCISE_BY_ID.get(s.exerciseId);
    assert(exercise && exercise.equipment.length === 1 && exercise.equipment[0] === 'dumbbells');
    assert(s.loadUnit === 'single' || s.loadUnit === 'each');
    assert(s.prescribedWeightLb && s.prescribedWeightLb <= 50 && s.repRange);
    assert(exercise.unilateral ? s.side === 'right' || s.side === 'left' : !s.side);
    const next = steps[i + 1];
    return [
      {
        exerciseId: exercise.id,
        side: s.side ?? 'both',
        variant: s.loadUnit,
        weightLb: s.prescribedWeightLb,
        min: s.repRange.min,
        max: s.repRange.max,
        set: s.setIndex,
        sets: s.totalSets,
        restSec: next?.kind === 'rest' ? next.durationSec : 0,
      },
    ];
  });
  return { id: day.id, name: day.label, items };
});
const catalog = [...EXERCISE_BY_ID.keys()].map((id) => {
  const e = EXERCISE_BY_ID.get(id)!;
  return {
    id,
    name: e.name,
    equipment: e.equipment.join('+'),
    direct: !!ARM_FOCUS.days.flatMap((d) => d.exercises).find((x) => x.exerciseId === id)?.direct,
    unilateral: !!e.unilateral,
    tempoSec: e.tempoSecPerRep,
    instructions: e.instructions,
    cues: e.cues,
  };
});
write('main/assets', 'starter.json', { schemaVersion: 1, id: ARM_FOCUS.id, catalog, days });
const pilot = ['heavy-dumbbell-lateral-raise', 'overhead-tricep-extension', 'dumbbell-curl'].map(
  (id, i) => {
    const item = days.flatMap((d) => d.items).find((s) => s.exerciseId === id);
    assert(item && item.side === 'both');
    return { ...item, sets: 1, restSec: i === 2 ? 0 : 8 };
  },
);
const fixture = { schemaVersion: 1, id: 'pilot-v1', name: 'Three-movement pilot', items: pilot };
write('debug/assets', 'pilot.json', fixture);
write('test/resources', 'oracle.json', {
  fixture,
  expected: [pilot[0].min + 1, pilot[1].min, pilot[2].min],
});
const shared = fromJSON(readFileSync('shared/fixtures/arm-focus-v1.json', 'utf8'));
assert.deepEqual(shared, starter);
write('main/assets', 'arm-focus-v1.json', shared);

// Replay identical clean upper-bound results through both engines, including cap and deload.
const logs: ProgramSessionLog[] = [];
const reference = Array.from({ length: 60 }, (_, cursor) => {
  const { plan, selectedDay, week } = armSession(
    cursor,
    logs,
    { ...defaults, volume: 12 },
    EXERCISE_BY_ID,
  )!;
  const steps = buildSteps(plan, EXERCISE_BY_ID);
  const expected = steps.flatMap((s, index) => {
    if (s.kind !== 'work') return [];
    const rest = steps[index + 1];
    return [
      [
        s.exerciseId,
        s.side ?? 'both',
        s.loadUnit,
        s.prescribedWeightLb,
        s.repRange!.min,
        s.repRange!.max,
        s.setIndex,
        s.totalSets,
        rest?.kind === 'rest' ? rest.durationSec : 0,
      ].join('/'),
    ];
  });
  logs.unshift({
    id: String(cursor),
    completedAt: '',
    programId: ARM_FOCUS.id,
    week,
    sessionNumber: cursor + 1,
    dayId: selectedDay.id,
    dayLabel: selectedDay.label,
    optionalDay: false,
    durationActualSec: 0,
    skippedExerciseIds: [],
    exercises: selectedDay.exercises.map((e) => {
      const sets = steps.filter((s) => s.kind === 'work' && s.exerciseId === e.exerciseId);
      const first = sets[0];
      assert(first.kind === 'work' && first.totalSets);
      return {
        exerciseId: e.exerciseId,
        unilateral: !!first.side,
        setsTarget: first.totalSets,
        targetWeightLb: first.prescribedWeightLb!,
        repRange: first.repRange!,
        recommendation: '',
        skippedSetIndexes: [],
        repsCompleted: sets.map(() => first.repRange!.max),
        actuals: sets.map(() => ({
          clean: true,
          weightLb: first.prescribedWeightLb!,
          loadUnit: first.loadUnit!,
        })),
      };
    }),
  });
  return { seconds: plan.estimatedDurationSec, expected };
});
write('test/resources', 'arm-focus-oracle.json', reference);

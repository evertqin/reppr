import type { Exercise, WorkoutPlan } from '../../domain/types';
import type { ProgramSessionLog, SetActual } from '../program/model';
import { buildSteps, type WorkStep } from './machine';

export interface GuidedSet extends WorkStep {
  reps: number;
  /** Timed holds and warm-up moves follow the clock instead of a rep count. */
  timed: boolean;
  tempo: number;
  rest: number;
  elapsedTarget: number;
}

export function guidedSets(plan: WorkoutPlan, library: ReadonlyMap<string, Exercise>): GuidedSet[] {
  const steps = buildSteps(plan, library);
  return steps.flatMap((step, i) => {
    if (step.kind !== 'work') return [];
    const timed = step.reps == null && step.durationSec != null;
    const reps = timed ? 0 : (step.repRange?.min ?? step.reps ?? 1);
    const tempo = timed
      ? step.durationSec! * 1000
      : (library.get(step.exerciseId)?.tempoSecPerRep ?? 3) * 1000;
    const next = steps[i + 1];
    return [
      {
        ...step,
        reps,
        timed,
        tempo,
        elapsedTarget: timed ? tempo : reps * tempo,
        rest: next?.kind === 'rest' ? next.durationSec * 1000 : 0,
      },
    ];
  });
}

export type GuidedClock = {
  sets: GuidedSet[];
  index: number;
  phase: 'ready' | 'work' | 'rest' | 'finished';
  remaining: number;
  paused: boolean;
  skipped: number[];
  elapsed: number;
};
export function begin(sets: GuidedSet[]): GuidedClock {
  return {
    sets,
    index: 0,
    phase: 'ready',
    remaining: 8000,
    paused: false,
    skipped: [],
    elapsed: 0,
  };
}

function advance(s: GuidedClock): GuidedClock {
  const set = s.sets[s.index];
  if (s.phase !== 'work') return { ...s, phase: 'work', remaining: set.elapsedTarget };
  if (s.index === s.sets.length - 1) return { ...s, phase: 'finished', remaining: 0 };
  const index = s.index + 1;
  return {
    ...s,
    index,
    phase: set.rest ? 'rest' : 'work',
    remaining: set.rest || s.sets[index].elapsedTarget,
  };
}

export type Action = 'pause' | 'resume' | 'skip' | 'replay' | 'extend' | number;
export function guidedClock(state: GuidedClock, action: Action): GuidedClock {
  if (state.phase === 'finished') return state;
  if (action === 'resume') return { ...state, paused: false };
  if (state.paused) return state;
  if (action === 'pause') return { ...state, paused: true };
  if (action === 'extend')
    return state.phase === 'rest' ? { ...state, remaining: state.remaining + 30000 } : state;
  if (action === 'replay') {
    const index = state.phase === 'rest' ? state.index - 1 : state.index;
    return {
      ...state,
      index,
      phase: 'ready',
      remaining: 8000,
      skipped: state.skipped.filter((i) => i < index),
    };
  }
  if (action === 'skip')
    return advance(
      state.phase === 'work' ? { ...state, skipped: [...state.skipped, state.index] } : state,
    );
  let s = state;
  let delta = action;
  while (delta > 0 && s.phase !== 'finished') {
    const used = Math.min(delta, s.remaining);
    s = { ...s, remaining: s.remaining - used, elapsed: s.elapsed + used };
    delta -= used;
    if (!s.remaining) s = advance(s);
  }
  return s;
}

export type ReviewRow = SetActual & { reps: number | null };
export function targets(clock: GuidedClock): ReviewRow[] {
  return clock.sets.map((s, i) => ({
    reps: clock.skipped.includes(i) ? null : s.reps,
    weightLb: s.prescribedWeightLb ?? 0,
    loadUnit: s.loadUnit ?? 'each',
    ...(s.band && { band: s.band }),
    clean: true,
  }));
}

export function guidedLog(
  plan: WorkoutPlan,
  clock: GuidedClock,
  completedAt: string,
  review?: ReviewRow[],
): ProgramSessionLog {
  const meta = plan.programSession!;
  const groups = new Map<string, number[]>();
  clock.sets.forEach((s, i) => {
    // Warm-up, cool-down and timed holds are guidance only; log programmed sets.
    if (!s.repRange) return;
    const key = s.blockIndex + '/' + s.itemIndex;
    const list = groups.get(key) ?? [];
    list.push(i);
    groups.set(key, list);
  });
  const exercises = [...groups.values()].map((indices) => {
    const s = clock.sets[indices[0]];
    const skippedSetIndexes = indices.flatMap((i, n) =>
      (review ? review[i].reps === null : clock.skipped.includes(i)) ? [n] : [],
    );
    return {
      exerciseId: s.exerciseId,
      targetWeightLb: s.prescribedWeightLb ?? 0,
      repRange: s.repRange!,
      setsTarget: s.totalSets!,
      unilateral: !!s.side,
      guidedTargets: indices.map((i) => clock.sets[i].reps),
      guidedUnit: s.loadUnit,
      ...(s.band && { guidedBand: s.band }),
      repsCompleted: indices.map((i) => review?.[i].reps ?? null),
      skippedSetIndexes,
      recommendation: s.recommendation ?? '',
      actuals: indices.map((i) => {
        const row = review?.[i];
        return row?.reps == null
          ? null
          : {
              weightLb: row.weightLb,
              loadUnit: row.loadUnit,
              ...(row.band && { band: row.band }),
              clean: row.clean,
            };
      }),
    };
  });
  return {
    ...meta,
    id: 'guided:' + plan.id,
    completedAt,
    durationActualSec: Math.round(clock.elapsed / 1000),
    guided: review ? 'confirmed' : 'unconfirmed',
    exercises,
    skippedExerciseIds: exercises
      .filter((e) => e.skippedSetIndexes.length === e.repsCompleted.length)
      .map((e) => e.exerciseId),
  };
}

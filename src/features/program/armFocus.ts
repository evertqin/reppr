import type { Exercise } from '../../domain/types';
import { ARM_FOCUS_ID } from '../../domain/timing';
import { estimateDurationSec } from '../generator';
import {
  createProgramPlan,
  getScheduledPrimaryDay,
  type ProgramDefinition,
  type ProgramDayTemplate,
  type ProgramExerciseTemplate,
  type ProgramExerciseLog,
  type ProgramSessionLog,
  type ExerciseProgressTarget,
} from './model';

export interface ArmSettings {
  weightStepLb: 5 | 2.5;
  restSec: 0 | 120 | 150 | 180;
  volume: 8 | 10 | 12;
}

export const defaults: ArmSettings = { weightStepLb: 5, restSec: 0, volume: 8 };

function lift(
  exerciseId: string,
  sets: number,
  startWeightLb: number,
  kind: 'compound' | 'accessory' | 'biceps' | 'triceps',
  loadUnit: 'each' | 'single' = 'each',
): ProgramExerciseTemplate {
  return {
    exerciseId,
    sets,
    startWeightLb,
    loadUnit,
    restSec: kind === 'compound' ? 120 : 90,
    direct: kind === 'biceps' || kind === 'triceps' ? kind : undefined,
    repRange: kind === 'accessory' ? { min: 12, max: 16 } : { min: 8, max: 12 },
  };
}

function day(n: number, focus: string, exercises: ProgramExerciseTemplate[]): ProgramDayTemplate {
  return {
    id: 'arm-day-' + n,
    label: 'Day ' + n + ' · ' + focus,
    kind: 'primary',
    focus: 'Dumbbells and floor space · Right side first for single-side work',
    estimatedDurationMin: 50,
    exercises,
  };
}

export const ARM_FOCUS: ProgramDefinition = {
  id: ARM_FOCUS_ID,
  name: '12-Week Arm Focus',
  weeks: 12,
  primaryDaysPerWeek: 5,
  dumbbellMaxLb: 50,
  weightStepLb: 5,
  phases: [
    { id: 'calibrate', label: 'Calibration', weekStart: 1, weekEnd: 1 },
    { id: 'build', label: 'Build', weekStart: 2, weekEnd: 6 },
    { id: 'progress', label: 'Progress', weekStart: 7, weekEnd: 10 },
    { id: 'deload', label: 'Deload', weekStart: 11, weekEnd: 11 },
    { id: 'assess', label: 'Repeat baseline at the same effort', weekStart: 12, weekEnd: 12 },
  ].map((phase) => ({ ...phase, setDelta: 0, repRangeShift: 0 })),
  days: [
    day(1, 'Monday · Chest, shoulders & triceps', [
      lift('single-arm-dumbbell-chest-press', 4, 25, 'compound', 'single'),
      lift('standing-dumbbell-shoulder-press', 4, 20, 'compound'),
      lift('pullover-to-press', 3, 15, 'compound'),
      lift('heavy-dumbbell-lateral-raise', 3, 10, 'accessory'),
      lift('overhead-tricep-extension', 3, 20, 'triceps', 'single'),
    ]),
    day(2, 'Tuesday · Back & biceps', [
      lift('single-arm-neutral-grip-row', 4, 30, 'compound', 'single'),
      lift('dumbbell-row', 4, 25, 'compound'),
      lift('pause-dumbbell-pullover', 3, 20, 'compound', 'single'),
      lift('single-arm-bent-arm-raise', 3, 10, 'accessory', 'single'),
      lift('dumbbell-curl', 3, 25, 'biceps'),
    ]),
    day(3, 'Wednesday · Legs & core', [
      lift('goblet-squat', 4, 30, 'compound', 'single'),
      lift('reverse-lunge', 4, 15, 'compound'),
      lift('dumbbell-rdl', 4, 25, 'compound'),
      lift('heavy-dumbbell-calf-raise', 3, 20, 'accessory'),
      lift('plank-drag-through', 3, 10, 'accessory', 'single'),
    ]),
    day(4, 'Thursday · Arms & shoulders', [
      lift('standing-dumbbell-shoulder-press', 4, 20, 'compound'),
      lift('single-arm-hammer-curl', 3, 20, 'biceps', 'single'),
      lift('single-arm-oh-tricep-extension', 3, 10, 'triceps', 'single'),
      lift('heavy-dumbbell-lateral-raise', 3, 10, 'accessory'),
      lift('single-arm-front-raise', 3, 10, 'accessory', 'single'),
    ]),
    day(5, 'Saturday · Upper body', [
      lift('single-arm-dumbbell-chest-press', 4, 25, 'compound', 'single'),
      lift('single-arm-neutral-grip-row', 4, 30, 'compound', 'single'),
      lift('heavy-dumbbell-lateral-raise', 4, 10, 'accessory'),
      lift('heavy-dumbbell-hammer-curl', 2, 20, 'biceps'),
      lift('dumbbell-skull-crusher', 2, 15, 'triceps'),
    ]),
  ],
};

function missed(log: ProgramExerciseLog) {
  return log.repsCompleted.some((rep) => rep != null && rep < log.repRange.min);
}

export function armTarget(
  template: ProgramExerciseTemplate,
  history: ProgramExerciseLog[],
  step: number,
): ExerciseProgressTarget {
  const [last, prior] = history;
  const reps = last?.repsCompleted ?? [];
  const actuals = last?.actuals ?? [];
  const recorded = actuals.find((a) => a != null);
  const unit = recorded?.loadUnit ?? last?.guidedUnit ?? template.loadUnit ?? 'each';
  const load = recorded?.weightLb ?? last?.targetWeightLb ?? template.startWeightLb;
  const complete =
    last &&
    reps.length === last.setsTarget * (last.unilateral ? 2 : 1) &&
    !last.skippedSetIndexes.length &&
    reps.every(
      (rep, i) =>
        rep != null &&
        rep >= last.repRange.max &&
        actuals[i]?.clean &&
        actuals[i]?.weightLb === load &&
        actuals[i]?.loadUnit === unit,
    );
  // Switching back to larger increments must keep the next prescription selectable.
  const targetWeightLb = Math.min(
    50,
    Math.max(step, Math.floor(load / step) * step + (complete ? step : 0)),
  );
  const extended = load === 50 && (complete || last?.repRange.max > template.repRange.max);
  const repRange = extended
    ? { min: template.repRange.max, max: template.repRange.max + 4 }
    : template.repRange;
  const recommendation =
    last && prior && missed(last) && missed(prior)
      ? 'Below range twice. Try one step lighter.'
      : extended
        ? 'At 50 lb, build reps within the extended range.'
        : complete
          ? 'All sets clean. Increase one step.'
          : 'Log strict reps with about two left.';
  return {
    targetWeightLb,
    repRange,
    recommendation,
    previousPerformance:
      last &&
      reps
        .map((r, i) => {
          const a = actuals[i];
          if (last.guidedTargets && !a && !last.skippedSetIndexes.includes(i)) return 'Guided · unconfirmed';
          return r == null || !a ? 'Skipped' : `${r} × ${a.weightLb} lb ${a.loadUnit}`;
        })
        .join(' / '),
    previousReps: reps.filter((r): r is number => r != null),
    nextSessionTarget: `${targetWeightLb} lb ${unit} × ${repRange.min}–${repRange.max}`,
  };
}

export function armSession(
  cursor: number,
  logs: ProgramSessionLog[],
  settings: ArmSettings,
  byId: ReadonlyMap<string, Exercise>,
  definition: ProgramDefinition = ARM_FOCUS,
) {
  if (cursor >= ARM_FOCUS.weeks * ARM_FOCUS.primaryDaysPerWeek) return null;
  const week = Math.floor(cursor / 5) + 1;
  const base = getScheduledPrimaryDay(definition, cursor);
  const volume = Math.min(settings.volume, week === 1 || week === 12 ? 8 : week < 7 ? 10 : 12);
  const exerciseTargets: Record<string, ExerciseProgressTarget> = {};
  const exercises = base.exercises.map((template) => {
    const history = logs.flatMap((log) =>
      log.exercises.filter((e) => e.exerciseId === template.exerciseId),
    );
    const last = history[0]?.actuals?.find((a) => a != null);
    exerciseTargets[template.exerciseId] = armTarget(template, history, settings.weightStepLb);
    const bonus = template.direct && volume >= 10 ? (cursor % 5 === 4 ? volume - 10 : 1) : 0;
    return {
      ...template,
      loadUnit: last?.loadUnit ?? history[0]?.guidedUnit ?? template.loadUnit,
      sets: week === 11 ? Math.max(1, template.sets + bonus - 1) : template.sets + bonus,
      restSec: settings.restSec || (week === 11 ? 180 : template.restSec),
    };
  });
  const selectedDay = { ...base, exercises };
  const build = () => {
    const plan = createProgramPlan({
      program: { ...definition, weightStepLb: settings.weightStepLb },
      week,
      day: selectedDay,
      sessionNumber: cursor + 1,
      exerciseTargets,
    });
    plan.estimatedDurationSec = estimateDurationSec(plan, byId);
    return plan;
  };
  let plan = build();
  // Keep the prescribed rests. Trim isolation work before the main lifts.
  while (plan.estimatedDurationSec > 3600) {
    const candidates = exercises.filter((e) => e.sets > 1 && !e.direct);
    const trim =
      candidates.find((e) => e.repRange.min === 12) ??
      candidates.sort((a, b) => b.sets - a.sets)[0];
    if (!trim) break;
    trim.sets--;
    plan = build();
  }
  return { plan, selectedDay, exerciseTargets, week };
}

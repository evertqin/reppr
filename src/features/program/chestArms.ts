import {
  BAND_LEVELS,
  type BandLevel,
  type Exercise,
  type PlanBlock,
  type PlanItem,
  type WorkoutPlan,
} from '../../domain/types';
import { CHEST_ARMS_ID } from '../../domain/timing';
import { estimateDurationSec } from '../generator';
import type {
  ExerciseProgressTarget,
  ProgramExerciseLog,
  ProgramRepRange,
  ProgramSessionLog,
} from './model';

export type LoadKind = 'dumbbell' | 'band' | 'bodyweight';

export interface PairMove {
  exerciseId: string;
  load: LoadKind;
  /** Rep range for logged moves; timed holds use holdSec instead. */
  repRange?: ProgramRepRange;
  /** Hold seconds per side: [regular weeks, weeks 7-11]. */
  holdSec?: [number, number];
  startWeightLb?: number;
  loadUnit?: 'each' | 'single';
  band?: BandLevel;
  direct?: 'chest' | 'biceps' | 'triceps';
  notes?: string;
}

export interface PairBlock {
  id: 'A' | 'B' | 'C' | 'D';
  /** Rest after the second move of each round. */
  roundRestSec: number;
  moves: [PairMove, PairMove];
}

export interface ChestArmsDay {
  id: string;
  label: string;
  focus: string;
  pairs: PairBlock[];
  finish: [string, string];
}

export interface ChestArmsPhase {
  weekStart: number;
  weekEnd: number;
  label: string;
  effort: string;
  note: string;
}

export const CHEST_ARMS_WEEKS = 12;
export const CHEST_ARMS_DAYS_PER_WEEK = 4;
export const CHEST_ARMS_SESSIONS = CHEST_ARMS_WEEKS * CHEST_ARMS_DAYS_PER_WEEK;
export const PAIR_SWITCH_SEC = 20;
export const BLOCK_CHANGE_SEC = 45;
const DUMBBELL_STEP_LB = 5;
const DUMBBELL_MAX_LB = 50;

const db = (
  exerciseId: string,
  min: number,
  max: number,
  startWeightLb: number,
  loadUnit: 'each' | 'single' = 'each',
  direct?: PairMove['direct'],
): PairMove => ({ exerciseId, load: 'dumbbell', repRange: { min, max }, startWeightLb, loadUnit, direct });
const band = (
  exerciseId: string,
  min: number,
  max: number,
  level: BandLevel,
  direct?: PairMove['direct'],
): PairMove => ({ exerciseId, load: 'band', repRange: { min, max }, band: level, direct });
const bw = (exerciseId: string, min: number, max: number, direct?: PairMove['direct']): PairMove => ({
  exerciseId,
  load: 'bodyweight',
  repRange: { min, max },
  direct,
});
const hold = (exerciseId: string, regular: number, build: number): PairMove => ({
  exerciseId,
  load: 'bodyweight',
  holdSec: [regular, build],
});

export const CHEST_ARMS_PHASES: ChestArmsPhase[] = [
  { weekStart: 1, weekEnd: 1, label: 'Entry', effort: '3 reps in reserve', note: 'Two rounds per pair. Calibrate each dumbbell setting and band before logging; leave spare time unused.' },
  { weekStart: 2, weekEnd: 2, label: 'Ramp', effort: '2-3 reps in reserve', note: 'Three rounds on primary pairs A and B, two on C and D.' },
  { weekStart: 3, weekEnd: 5, label: 'Build', effort: '2-3 reps in reserve', note: 'Three rounds per pair if recovered. Progress clean reps, then load.' },
  { weekStart: 6, weekEnd: 6, label: 'Recovery', effort: '4 reps in reserve', note: 'Two rounds per pair. Use a lighter load if needed.' },
  { weekStart: 7, weekEnd: 10, label: 'Build', effort: '1-2 reps in reserve', note: 'Three rounds where recovery allows. Keep the anchor lifts.' },
  { weekStart: 11, weekEnd: 11, label: 'Consolidate', effort: '1-2 reps in reserve', note: 'Keep quality and compare reps and load. No maximal tests.' },
  { weekStart: 12, weekEnd: 12, label: 'Recovery / reassess', effort: '3-4 reps in reserve', note: 'Two rounds. Compare chest and arm measurements with consistent logs.' },
];

export const CHEST_ARMS_DAYS: ChestArmsDay[] = [
  {
    id: 'ca-mon',
    label: 'Mon · Chest + arms A',
    focus: 'Chest, back and arms · flat bench and a long band',
    pairs: [
      { id: 'A', roundRestSec: 45, moves: [db('dumbbell-bench-press', 8, 12, 35, 'each', 'chest'), band('band-bent-over-row', 10, 15, 'medium')] },
      { id: 'B', roundRestSec: 45, moves: [db('single-arm-dumbbell-row', 8, 12, 35, 'single'), bw('incline-pushup', 8, 15, 'chest')] },
      { id: 'C', roundRestSec: 30, moves: [db('seated-dumbbell-curl', 10, 15, 20, 'each', 'biceps'), band('band-overhead-tricep-extension', 10, 15, 'medium', 'triceps')] },
      { id: 'D', roundRestSec: 20, moves: [db('lateral-raise', 12, 20, 10), bw('dead-bug', 8, 12)] },
    ],
    finish: ['march-in-place', 'bird-dog'],
  },
  {
    id: 'ca-tue',
    label: 'Tue · Lower + biceps',
    focus: 'Lower body, biceps and core',
    pairs: [
      { id: 'A', roundRestSec: 45, moves: [db('dumbbell-rdl', 8, 12, 35), band('band-curl', 10, 15, 'medium', 'biceps')] },
      { id: 'B', roundRestSec: 45, moves: [db('goblet-squat', 8, 15, 40, 'single'), band('band-lateral-raise', 12, 20, 'light')] },
      { id: 'C', roundRestSec: 30, moves: [db('reverse-lunge', 8, 12, 20), hold('plank', 30, 40)] },
      { id: 'D', roundRestSec: 20, moves: [db('dumbbell-calf-raise', 12, 20, 30), bw('glute-bridge', 12, 20)] },
    ],
    finish: ['step-jack', 'side-step'],
  },
  {
    id: 'ca-thu',
    label: 'Thu · Chest + arms B',
    focus: 'Chest, back and arms · floor press and push-up variations',
    pairs: [
      { id: 'A', roundRestSec: 45, moves: [db('dumbbell-floor-press', 8, 12, 35, 'each', 'chest'), band('band-pull-apart', 12, 20, 'light')] },
      { id: 'B', roundRestSec: 45, moves: [db('dumbbell-row', 8, 12, 30), bw('decline-pushup', 8, 15, 'chest')] },
      { id: 'C', roundRestSec: 30, moves: [db('overhead-tricep-extension', 10, 15, 25, 'single', 'triceps'), band('band-curl', 10, 15, 'medium', 'biceps')] },
      { id: 'D', roundRestSec: 20, moves: [db('hammer-curl', 10, 15, 20, 'each', 'biceps'), hold('side-plank', 25, 30)] },
    ],
    finish: ['march-in-place', 'band-pull-apart'],
  },
  {
    id: 'ca-sat',
    label: 'Sat · Lower + triceps',
    focus: 'Lower body, shoulders and triceps',
    pairs: [
      { id: 'A', roundRestSec: 45, moves: [db('dumbbell-front-squat', 8, 12, 25), band('band-bent-over-row', 10, 15, 'medium')] },
      { id: 'B', roundRestSec: 45, moves: [db('dumbbell-hip-thrust', 10, 15, 40, 'single'), band('band-tricep-kickback', 12, 20, 'medium', 'triceps')] },
      { id: 'C', roundRestSec: 30, moves: [db('bulgarian-split-squat', 8, 12, 20), bw('dead-bug', 8, 12)] },
      { id: 'D', roundRestSec: 20, moves: [db('seated-dumbbell-shoulder-press', 8, 12, 20), bw('single-leg-calf-raise', 12, 20)] },
    ],
    finish: ['step-jack', 'bird-dog'],
  },
];

const WARM_UP: Array<[string, number]> = [
  ['march-in-place', 60],
  ['arm-circles', 30],
  ['hip-circles', 30],
  ['world-greatest-stretch', 60],
  ['step-jack', 60],
];
const COOL_DOWN: Array<[string, number]> = [
  ['child-pose', 60],
  ['cat-cow', 60],
  ['world-greatest-stretch', 60],
];

export function chestArmsPhase(week: number): ChestArmsPhase {
  return CHEST_ARMS_PHASES.find((p) => week >= p.weekStart && week <= p.weekEnd) ?? CHEST_ARMS_PHASES[0];
}

export function roundsFor(week: number, pairIndex: number): number {
  if (week === 1 || week === 6 || week === 12) return 2;
  if (week === 2) return pairIndex < 2 ? 3 : 2;
  return 3;
}

export function holdFor(move: PairMove, week: number): number {
  const [regular, build] = move.holdSec ?? [30, 30];
  return week >= 7 && week <= 11 ? build : regular;
}

export function exerciseIds(): string[] {
  const ids = new Set<string>();
  for (const [id] of [...WARM_UP, ...COOL_DOWN]) ids.add(id);
  for (const day of CHEST_ARMS_DAYS) {
    day.finish.forEach((id) => ids.add(id));
    day.pairs.forEach((pair) => pair.moves.forEach((m) => ids.add(m.exerciseId)));
  }
  return [...ids];
}

const isCompleteAt = (
  last: ProgramExerciseLog,
  matches: (actual: NonNullable<NonNullable<ProgramExerciseLog['actuals']>[number]>) => boolean,
) => {
  const reps = last.repsCompleted;
  const actuals = last.actuals ?? [];
  return (
    reps.length === last.setsTarget * (last.unilateral ? 2 : 1) &&
    !last.skippedSetIndexes.length &&
    reps.every((rep, i) => rep != null && rep >= last.repRange.max && !!actuals[i]?.clean && matches(actuals[i]!))
  );
};

const below = (log: ProgramExerciseLog) =>
  log.repsCompleted.some((rep) => rep != null && rep < log.repRange.min);

const bandLabel = (level: BandLevel) => level.replace('-', ' ') + ' band';

/** Progress from confirmed clean sets only; guided, unconfirmed sessions hold the prescription. */
export function chestArmsTarget(move: PairMove, history: ProgramExerciseLog[]): ExerciseProgressTarget {
  const repRange = move.repRange ?? { min: 1, max: 1 };
  const [last, prior] = history;
  const actuals = last?.actuals ?? [];
  const recorded = actuals.find((a) => a != null);
  const struggling = !!last && !!prior && below(last) && below(prior);
  const previousReps = last?.repsCompleted.filter((r): r is number => r != null) ?? [];
  const previousPerformance =
    last &&
    last.repsCompleted
      .map((r, i) => {
        const a = actuals[i];
        if (last.guidedTargets && !a && !last.skippedSetIndexes.includes(i)) return 'Guided · unconfirmed';
        if (r == null || !a) return 'Skipped';
        if (a.band) return `${r} × ${bandLabel(a.band)}`;
        return a.weightLb > 0 ? `${r} × ${a.weightLb} lb ${a.loadUnit}` : `${r}`;
      })
      .join(' / ');

  if (move.load === 'band') {
    const current = recorded?.band ?? last?.guidedBand ?? move.band ?? 'light';
    const complete = !!last && isCompleteAt(last, (a) => a.band === current);
    const index = BAND_LEVELS.indexOf(current);
    const next = complete
      ? BAND_LEVELS[Math.min(BAND_LEVELS.length - 1, index + 1)]
      : struggling
        ? BAND_LEVELS[Math.max(0, index - 1)]
        : current;
    const top = BAND_LEVELS.length - 1;
    const extended =
      index === top && next === BAND_LEVELS[top] && (complete || (!!last && last.repRange.max > repRange.max));
    const range = extended ? { min: repRange.max, max: repRange.max + 4 } : repRange;
    return {
      targetWeightLb: 0,
      band: next,
      repRange: range,
      previousReps,
      previousPerformance,
      recommendation: extended
        ? 'Heaviest band reached. Widen your stance or add reps in the extended range.'
        : complete
          ? `All sets clean at the top. Move to the ${bandLabel(next)}.`
          : struggling
            ? `Below range twice. Use the ${bandLabel(next)}.`
            : 'Record the band you used and keep about two reps in reserve.',
      nextSessionTarget: `${bandLabel(next)} × ${range.min}–${range.max}`,
    };
  }

  if (move.load === 'bodyweight') {
    const complete = !!last && isCompleteAt(last, () => true);
    return {
      targetWeightLb: 0,
      repRange,
      previousReps,
      previousPerformance,
      recommendation: complete
        ? 'Top of the range on every set. Move to a harder variation when ready.'
        : 'Add clean reps toward the top of the range.',
      nextSessionTarget: `Bodyweight × ${repRange.min}–${repRange.max}`,
    };
  }

  const unit = recorded?.loadUnit ?? last?.guidedUnit ?? move.loadUnit ?? 'each';
  const load = recorded?.weightLb ?? last?.targetWeightLb ?? move.startWeightLb ?? DUMBBELL_STEP_LB;
  const complete = !!last && isCompleteAt(last, (a) => a.weightLb === load && a.loadUnit === unit);
  const targetWeightLb = Math.min(
    DUMBBELL_MAX_LB,
    Math.max(
      DUMBBELL_STEP_LB,
      Math.floor(load / DUMBBELL_STEP_LB) * DUMBBELL_STEP_LB +
        (complete ? DUMBBELL_STEP_LB : struggling ? -DUMBBELL_STEP_LB : 0),
    ),
  );
  // Stay in the extended range once earned so it does not flip back after a shorter session.
  const extended =
    load === DUMBBELL_MAX_LB &&
    targetWeightLb === DUMBBELL_MAX_LB &&
    (complete || (!!last && last.repRange.max > repRange.max));
  const range = extended ? { min: repRange.max, max: repRange.max + 4 } : repRange;
  return {
    targetWeightLb,
    loadUnit: unit,
    repRange: range,
    previousReps,
    previousPerformance,
    recommendation: extended
      ? 'At 50 lb, build reps within the extended range.'
      : complete
        ? 'All sets clean at the top. Increase one step.'
        : struggling
          ? 'Below range twice. Try one step lighter.'
          : last
            ? 'Keep the load and beat last time with clean reps.'
            : 'Calibrate: pick a load that leaves about three clean reps in reserve.',
    nextSessionTarget: `${targetWeightLb} lb ${unit} × ${range.min}–${range.max}`,
  };
}

function timedBlock(id: string, kind: PlanBlock['kind'], label: string, moves: Array<[string, number]>, restAfterSec: number): PlanBlock {
  return {
    id,
    kind,
    label,
    rounds: 1,
    interItemRestSec: 0,
    interRoundRestSec: 0,
    restAfterSec,
    items: moves.map(([exerciseId, workSec], i) => ({
      id: `${id}:${exerciseId}:${i}`,
      exerciseId,
      scheme: { kind: 'time', workSec, sets: 1, restSec: 0 },
    })),
  };
}

export interface ChestArmsSession {
  plan: WorkoutPlan;
  day: ChestArmsDay;
  week: number;
  phase: ChestArmsPhase;
  targets: Record<string, ExerciseProgressTarget>;
}

export function chestArmsSession(
  cursor: number,
  logs: ProgramSessionLog[],
  byId: ReadonlyMap<string, Exercise>,
  options: { finish: boolean } = { finish: true },
): ChestArmsSession | null {
  if (cursor >= CHEST_ARMS_SESSIONS) return null;
  const week = Math.floor(cursor / CHEST_ARMS_DAYS_PER_WEEK) + 1;
  const day = CHEST_ARMS_DAYS[cursor % CHEST_ARMS_DAYS_PER_WEEK];
  const phase = chestArmsPhase(week);
  const targets: Record<string, ExerciseProgressTarget> = {};
  const historyFor = (exerciseId: string) =>
    logs.flatMap((log) => log.exercises.filter((e) => e.exerciseId === exerciseId));

  const pairBlocks: PlanBlock[] = day.pairs.map((pair, pairIndex) => {
    const items: PlanItem[] = pair.moves.map((move, moveIndex) => {
      const id = `${day.id}:${pair.id}${moveIndex + 1}:${move.exerciseId}`;
      if (move.holdSec) {
        return { id, exerciseId: move.exerciseId, scheme: { kind: 'time', workSec: holdFor(move, week), sets: 1, restSec: 0 } };
      }
      const target = chestArmsTarget(move, historyFor(move.exerciseId));
      targets[move.exerciseId] ??= target;
      return {
        id,
        exerciseId: move.exerciseId,
        notes: move.notes,
        scheme: { kind: 'reps', reps: target.repRange.max, sets: 1, restSec: 0 },
        programmed: {
          mode: 'hypertrophy',
          programId: CHEST_ARMS_ID,
          week,
          dayId: day.id,
          dayLabel: day.label,
          ...(move.load === 'dumbbell' && {
            loadUnit: target.loadUnit ?? move.loadUnit ?? 'each',
            weightStepLb: DUMBBELL_STEP_LB,
          }),
          ...(target.band && { band: target.band }),
          prescribedWeightLb: target.targetWeightLb,
          repRange: target.repRange,
          previousReps: target.previousReps,
          recommendation: target.recommendation,
          nextSessionTarget: target.nextSessionTarget,
        },
      };
    });
    return {
      id: `pair-${pair.id}`,
      kind: 'main',
      label: `Pair ${pair.id}`,
      paired: true,
      rounds: roundsFor(week, pairIndex),
      interItemRestSec: PAIR_SWITCH_SEC,
      interRoundRestSec: pair.roundRestSec,
      restAfterSec: pairIndex < day.pairs.length - 1 ? BLOCK_CHANGE_SEC : PAIR_SWITCH_SEC,
      items,
    };
  });

  const finish: PlanBlock = {
    id: 'finish',
    kind: 'cooldown',
    label: 'Easy finish',
    rounds: 2,
    interItemRestSec: 20,
    interRoundRestSec: 20,
    restAfterSec: PAIR_SWITCH_SEC,
    items: day.finish.map((exerciseId, i) => ({
      id: `finish:${exerciseId}:${i}`,
      exerciseId,
      scheme: { kind: 'time', workSec: 40, sets: 1, restSec: 0 },
    })),
  };

  const blocks = [
    timedBlock('warmup', 'warmup', 'Warm-up', WARM_UP, BLOCK_CHANGE_SEC),
    ...pairBlocks,
    ...(options.finish ? [finish] : []),
    timedBlock('cooldown', 'cooldown', 'Cool-down', COOL_DOWN, 0),
  ];
  const plan: WorkoutPlan = {
    id: `program:${CHEST_ARMS_ID}:w${week}:s${cursor + 1}:${day.id}:${Date.now()}`,
    createdAt: new Date().toISOString(),
    name: `12-Week Chest & Arms - Week ${week} - ${day.label}`,
    config: {
      durationMin: 40,
      bodyParts: ['chest', 'biceps', 'triceps'],
      goal: 'hypertrophy',
      equipment: ['none', 'dumbbells', 'bands', 'bench'],
      style: 'straightSets',
      difficulty: 'intermediate',
    },
    blocks,
    estimatedDurationSec: 0,
    programSession: {
      programId: CHEST_ARMS_ID,
      week,
      sessionNumber: cursor + 1,
      dayId: day.id,
      dayLabel: day.label,
      optionalDay: false,
    },
  };
  plan.estimatedDurationSec = estimateDurationSec(plan, byId);
  return { plan, day, week, phase, targets };
}

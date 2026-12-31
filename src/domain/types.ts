export type MuscleGroup =
  | 'chest'
  | 'back'
  | 'shoulders'
  | 'biceps'
  | 'triceps'
  | 'quads'
  | 'hamstrings'
  | 'glutes'
  | 'calves'
  | 'core'
  | 'fullBody';

export const ALL_MUSCLE_GROUPS: MuscleGroup[] = [
  'chest',
  'back',
  'shoulders',
  'biceps',
  'triceps',
  'quads',
  'hamstrings',
  'glutes',
  'calves',
  'core',
  'fullBody',
];

/**
 * Compound classification used by the generator to enforce a sensible split of
 * exercises per session: a few from the BIG muscles (heavy compounds), 1-2
 * from the SMALL muscles (isolation), and AUX rounds out the session.
 */
export type MuscleGroupTier = 'big' | 'small' | 'aux';

export const MUSCLE_GROUP_TIER: Record<MuscleGroup, MuscleGroupTier> = {
  // BIG: heavy compound movements
  chest: 'big',
  back: 'big',
  quads: 'big',
  hamstrings: 'big',
  glutes: 'big',
  fullBody: 'big',
  // SMALL: arms + shoulders
  shoulders: 'small',
  biceps: 'small',
  triceps: 'small',
  // AUX: trunk + lower-leg, and anything that's effectively a finisher
  core: 'aux',
  calves: 'aux',
};

export type Equipment = 'none' | 'dumbbells' | 'bands' | 'pullupBar' | 'bench' | 'barbell';
export const ALL_EQUIPMENT: Equipment[] = [
  'none',
  'dumbbells',
  'bands',
  'pullupBar',
  'bench',
  'barbell',
];

export type Goal = 'strength' | 'hypertrophy' | 'endurance' | 'fatLoss' | 'mobility';
export const ALL_GOALS: Goal[] = ['strength', 'hypertrophy', 'endurance', 'fatLoss', 'mobility'];

export type Style = 'straightSets' | 'circuit' | 'hiit' | 'tabata';
export const ALL_STYLES: Style[] = ['straightSets', 'circuit', 'hiit', 'tabata'];

export type Difficulty = 'beginner' | 'intermediate' | 'advanced';
export const ALL_DIFFICULTIES: Difficulty[] = ['beginner', 'intermediate', 'advanced'];

export type BlockKind = 'warmup' | 'main' | 'core' | 'cooldown';

export type Scheme =
  | { kind: 'reps'; reps: number; sets: number; restSec: number }
  | { kind: 'time'; workSec: number; sets: number; restSec: number };

export type BandLevel = 'light' | 'medium' | 'heavy' | 'extra-heavy';
export const BAND_LEVELS: BandLevel[] = ['light', 'medium', 'heavy', 'extra-heavy'];

export interface ProgrammedItemMeta {
  mode: 'hypertrophy';
  programId: string;
  week: number;
  dayId: string;
  dayLabel: string;
  loadUnit?: 'each' | 'single';
  weightStepLb?: number;
  /** Band tension for band exercises; never converted to pounds. */
  band?: BandLevel;
  prescribedWeightLb: number;
  repRange: { min: number; max: number };
  previousReps: number[];
  recommendation?: string;
  nextSessionTarget?: string;
}

export interface ProgramSessionRef {
  edition?: string;
  programId: string;
  week: number;
  sessionNumber: number;
  dayId: string;
  dayLabel: string;
  optionalDay: boolean;
}

export interface Exercise {
  id: string;
  name: string;
  primaryMuscles: MuscleGroup[];
  secondaryMuscles: MuscleGroup[];
  equipment: Equipment[];
  difficulty: Difficulty;
  isWarmup?: boolean;
  isCooldown?: boolean;
  unilateral?: boolean;
  animationKey: string;
  cues: string[];
  instructions: string[];
  tempoSecPerRep: number;
  defaultScheme: Scheme;
  alternateExerciseIds?: string[];
  tags?: string[];
}

export interface PlanItem {
  id: string;
  exerciseId: string;
  scheme: Scheme;
  notes?: string;
  programmed?: ProgrammedItemMeta;
}

export interface PlanBlock {
  id: string;
  kind: BlockKind;
  label: string;
  rounds: number;
  items: PlanItem[];
  interItemRestSec: number;
  interRoundRestSec: number;
  /** Rest before the next block, e.g. time to change dumbbell settings. Defaults to 10 s. */
  restAfterSec?: number;
  /** Alternating pair: each round is one set of every item, numbered by round. */
  paired?: boolean;
}

export interface ConfigInput {
  durationMin: number;
  bodyParts: MuscleGroup[];
  goal: Goal;
  equipment: Equipment[];
  style: Style;
  difficulty: Difficulty;
  /**
   * Target share of *main-block* exercises that should be bodyweight-only
   * (equipment === ['none']), expressed 0..1. Ignored when no other equipment
   * is selected. Defaults to 0.5 when omitted.
   */
  bodyweightRatio?: number;
}

export interface WorkoutPlan {
  id: string;
  createdAt: string;
  name: string;
  config: ConfigInput;
  blocks: PlanBlock[];
  estimatedDurationSec: number;
  programSession?: ProgramSessionRef;
}

export interface CompletedSession {
  id: string;
  planId: string;
  completedAt: string;
  durationActualSec: number;
  skippedItemIds: string[];
}

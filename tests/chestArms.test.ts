import { describe, expect, it } from 'vitest';
import { EXERCISE_BY_ID as catalog } from '../src/data/exercises';
import { CHEST_ARMS_ID } from '../src/domain/timing';
import {
  CHEST_ARMS_DAYS,
  CHEST_ARMS_SESSIONS,
  chestArmsSession,
  chestArmsTarget,
  exerciseIds,
  type PairMove,
} from '../src/features/program/chestArms';
import type { ProgramExerciseLog, ProgramSessionLog } from '../src/features/program/model';
import { useProgramStore } from '../src/features/program/store';
import { buildSteps } from '../src/features/player/machine';
import { begin, guidedClock, guidedLog, guidedSets } from '../src/features/player/guided';

const session = (cursor: number, logs: ProgramSessionLog[] = [], finish = true) =>
  chestArmsSession(cursor, logs, catalog, { finish })!;

const guidedMin = (cursor: number) => {
  const sets = guidedSets(session(cursor).plan, catalog);
  return (8 + sets.reduce((sum, s) => sum + (s.elapsedTarget + s.rest) / 1000, 0)) / 60;
};

function logFor(move: PairMove, patch: Partial<ProgramExerciseLog> = {}): ProgramExerciseLog {
  const repRange = move.repRange!;
  return {
    exerciseId: move.exerciseId,
    targetWeightLb: move.startWeightLb ?? 0,
    repRange,
    setsTarget: 3,
    unilateral: false,
    repsCompleted: [repRange.max, repRange.max, repRange.max],
    skippedSetIndexes: [],
    recommendation: '',
    actuals: [0, 1, 2].map(() => ({
      weightLb: move.startWeightLb ?? 0,
      loadUnit: move.loadUnit ?? 'each',
      ...(move.band && { band: move.band }),
      clean: true,
    })),
    ...patch,
  };
}

const move = (id: string) =>
  CHEST_ARMS_DAYS.flatMap((d) => d.pairs.flatMap((p) => p.moves)).find((m) => m.exerciseId === id)!;

describe('12-Week Chest & Arms', () => {
  it('uses only catalog exercises and one dumbbell setting per pair', () => {
    expect(exerciseIds().filter((id) => !catalog.has(id))).toEqual([]);
    for (const day of CHEST_ARMS_DAYS)
      for (const pair of day.pairs)
        expect(pair.moves.filter((m) => m.load === 'dumbbell').length).toBeLessThanOrEqual(1);
  });

  it('schedules 48 sessions with the approved round ramp', () => {
    const rounds = (cursor: number) =>
      session(cursor).plan.blocks.filter((b) => b.paired).map((b) => b.rounds);
    expect(session(0).day.id).toBe('ca-mon');
    expect(session(3).day.id).toBe('ca-sat');
    expect(session(4)).toMatchObject({ week: 2, day: { id: 'ca-mon' } });
    expect(rounds(0)).toEqual([2, 2, 2, 2]);
    expect(rounds(4)).toEqual([3, 3, 2, 2]);
    expect(rounds(8)).toEqual([3, 3, 3, 3]);
    expect(rounds(20)).toEqual([2, 2, 2, 2]);
    expect(rounds(44)).toEqual([2, 2, 2, 2]);
    expect(chestArmsSession(CHEST_ARMS_SESSIONS, [], catalog)).toBeNull();
  });

  it('fits build weeks into 35-45 minutes and keeps the estimate in step with playback', () => {
    for (let cursor = 8; cursor < 12; cursor++) {
      const { plan } = session(cursor);
      const steps = buildSteps(plan, catalog);
      expect(steps.reduce((t, s) => t + s.durationSec!, 0)).toBe(plan.estimatedDurationSec);
      expect(plan.estimatedDurationSec / 60).toBeGreaterThanOrEqual(35);
      expect(plan.estimatedDurationSec / 60).toBeLessThanOrEqual(45);
      expect(guidedMin(cursor)).toBeGreaterThanOrEqual(35);
      expect(guidedMin(cursor)).toBeLessThanOrEqual(45);
    }
    expect(guidedMin(0)).toBeLessThan(guidedMin(8));
    expect(session(8, [], false).plan.estimatedDurationSec).toBeLessThan(session(8).plan.estimatedDurationSec);
  });

  it('gives 12 chest, 12 biceps and 9 triceps direct sets in a full week', () => {
    const direct: Record<string, number> = {};
    for (let cursor = 8; cursor < 12; cursor++) {
      const { plan, day } = session(cursor);
      day.pairs.forEach((pair) => {
        const rounds = plan.blocks.find((b) => b.id === `pair-${pair.id}`)!.rounds;
        pair.moves.forEach((m) => m.direct && (direct[m.direct] = (direct[m.direct] ?? 0) + rounds));
      });
    }
    expect(direct).toEqual({ chest: 12, biceps: 12, triceps: 9 });
  });

  it('alternates pair members with short switches, numbered by round', () => {
    const steps = buildSteps(session(8).plan, catalog);
    const pairA = steps.filter((s) => s.blockIndex === 1);
    expect(pairA.map((s) => (s.kind === 'work' ? `${s.exerciseId}#${s.setIndex}/${s.totalSets}` : s.durationSec))).toEqual([
      'dumbbell-bench-press#1/3', 20, 'band-bent-over-row#1/3', 45,
      'dumbbell-bench-press#2/3', 20, 'band-bent-over-row#2/3', 45,
      'dumbbell-bench-press#3/3', 20, 'band-bent-over-row#3/3', 45,
    ]);
    const bandStep = pairA.find((s) => s.kind === 'work' && s.exerciseId === 'band-bent-over-row');
    expect(bandStep).toMatchObject({ band: 'medium', prescribedWeightLb: 0 });
  });

  it('progresses dumbbells, bands and bodyweight from confirmed clean sets only', () => {
    const press = move('dumbbell-bench-press');
    expect(chestArmsTarget(press, [logFor(press)]).targetWeightLb).toBe(40);
    const unconfirmed = logFor(press, { guidedTargets: [8, 8, 8], repsCompleted: [null, null, null], actuals: [null, null, null] });
    expect(chestArmsTarget(press, [unconfirmed]).targetWeightLb).toBe(35);
    const formBreak = logFor(press);
    formBreak.actuals![1] = { ...formBreak.actuals![1]!, clean: false };
    expect(chestArmsTarget(press, [formBreak]).targetWeightLb).toBe(35);

    const row = move('band-bent-over-row');
    expect(chestArmsTarget(row, [logFor(row)])).toMatchObject({ band: 'heavy', targetWeightLb: 0 });
    const low = logFor(row, { repsCompleted: [6, 7, 6] });
    expect(chestArmsTarget(row, [low, low]).band).toBe('light');
    const top = logFor(row, { actuals: [0, 1, 2].map(() => ({ weightLb: 0, loadUnit: 'each' as const, band: 'extra-heavy' as const, clean: true })) });
    expect(chestArmsTarget(row, [top])).toMatchObject({ band: 'extra-heavy', repRange: { min: 15, max: 19 } });

    const pushup = move('incline-pushup');
    expect(chestArmsTarget(pushup, [logFor(pushup)])).toMatchObject({ targetWeightLb: 0 });
    expect(chestArmsTarget(pushup, [logFor(pushup)]).band).toBeUndefined();
  });

  it('carries the logged dumbbell unit into the next session', () => {
    const goblet = move('goblet-squat');
    const each = logFor(goblet, {
      targetWeightLb: 20,
      actuals: [0, 1, 2].map(() => ({ weightLb: 20, loadUnit: 'each' as const, clean: true })),
    });
    const log = { id: 'x', programId: CHEST_ARMS_ID, exercises: [each] } as unknown as ProgramSessionLog;
    const item = session(1, [log]).plan.blocks.flatMap((b) => b.items).find((i) => i.exerciseId === 'goblet-squat')!;
    expect(item.programmed).toMatchObject({ loadUnit: 'each', prescribedWeightLb: 25 });
  });

  it('keeps an earned extended range at 50 lb and the heaviest band', () => {
    const rdl = move('dumbbell-rdl');
    const at50 = (reps: number[], range = rdl.repRange!) =>
      logFor(rdl, {
        repRange: range,
        repsCompleted: reps,
        actuals: reps.map(() => ({ weightLb: 50, loadUnit: 'each' as const, clean: true })),
      });
    const first = chestArmsTarget(rdl, [at50([12, 12, 12])]);
    expect(first).toMatchObject({ targetWeightLb: 50, repRange: { min: 12, max: 16 } });
    expect(chestArmsTarget(rdl, [at50([14, 13, 12], first.repRange)]).repRange).toEqual({ min: 12, max: 16 });
    const low = at50([7, 7, 7], first.repRange);
    expect(chestArmsTarget(rdl, [low, low])).toMatchObject({ targetWeightLb: 45, repRange: rdl.repRange });

    const row = move('band-bent-over-row');
    const xh = (reps: number[], range = row.repRange!) =>
      logFor(row, {
        repRange: range,
        repsCompleted: reps,
        actuals: reps.map(() => ({ weightLb: 0, loadUnit: 'each' as const, band: 'extra-heavy' as const, clean: true })),
      });
    const earned = chestArmsTarget(row, [xh([15, 15, 15])]).repRange;
    expect(chestArmsTarget(row, [xh([16, 15, 15], earned)])).toMatchObject({ band: 'extra-heavy', repRange: earned });
  });

  it('logs only programmed sets from guided playback, with the band used', () => {
    const { plan } = session(0);
    const sets = guidedSets(plan, catalog);
    const warmup = sets[0];
    expect(warmup).toMatchObject({ exerciseId: 'march-in-place', timed: true, elapsedTarget: 60000 });
    let clock = begin(sets);
    while (clock.phase !== 'finished') clock = guidedClock(clock, 60000);
    const log = guidedLog(plan, clock, plan.createdAt);
    expect(log.exercises.map((e) => e.exerciseId)).not.toContain('march-in-place');
    expect(log.exercises).toHaveLength(8);
    expect(log.exercises.find((e) => e.exerciseId === 'band-bent-over-row')).toMatchObject({
      guidedBand: 'medium',
      setsTarget: 2,
      guidedTargets: [10, 10],
    });
  });

  it('keeps a separate history and cursor from the other programs', () => {
    const store = useProgramStore.getState();
    store.resetProgram();
    const { plan } = session(0);
    let clock = begin(guidedSets(plan, catalog));
    while (clock.phase !== 'finished') clock = guidedClock(clock, 60000);
    const log = guidedLog(plan, clock, plan.createdAt);
    store.appendLog({ ...log, sessionNumber: 2 });
    expect(useProgramStore.getState().chestLogs).toHaveLength(0);
    store.appendLog(log);
    store.appendLog({ ...log, id: 'retry' });
    const state = useProgramStore.getState();
    expect(state.chestLogs.map((l) => l.id)).toEqual([log.id]);
    expect(state).toMatchObject({ armLogs: [], logs: [], sessionCursor: 0 });
    expect(log.programId).toBe(CHEST_ARMS_ID);
    store.confirmGuided({ ...log, guided: 'confirmed' });
    expect(useProgramStore.getState().chestLogs[0].guided).toBe('confirmed');
    expect(chestArmsSession(1, useProgramStore.getState().chestLogs, catalog)?.day.id).toBe('ca-tue');
    store.resetProgram();
  });
});

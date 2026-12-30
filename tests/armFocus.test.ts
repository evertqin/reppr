import { describe, expect, it } from 'vitest';
import { EXERCISE_BY_ID as catalog } from '../src/data/exercises';
import { ARM_FOCUS, armSession, armTarget, defaults } from '../src/features/program/armFocus';
import {
  HYPERTROPHY_PROGRAM,
  type ProgramExerciseLog,
  type ProgramSessionLog,
} from '../src/features/program/model';
import { useProgramStore } from '../src/features/program/store';
import { buildSteps } from '../src/features/player/machine';

function finish(session: NonNullable<ReturnType<typeof armSession>>): ProgramSessionLog {
  const { plan } = session;
  return {
    ...plan.programSession!,
    id: plan.id,
    completedAt: plan.createdAt,
    durationActualSec: plan.estimatedDurationSec,
    skippedExerciseIds: [],
    exercises: plan.blocks[0].items.map((item) => {
      const { repRange, prescribedWeightLb, loadUnit } = item.programmed!;
      const unilateral = !!catalog.get(item.exerciseId)?.unilateral;
      const repsCompleted = Array(item.scheme.sets * (unilateral ? 2 : 1)).fill(repRange.max);
      return {
        exerciseId: item.exerciseId,
        targetWeightLb: prescribedWeightLb,
        repRange,
        unilateral,
        repsCompleted,
        setsTarget: item.scheme.sets,
        skippedSetIndexes: [],
        recommendation: '',
        actuals: repsCompleted.map(() => ({
          weightLb: prescribedWeightLb,
          loadUnit: loadUnit!,
          clean: true,
        })),
      };
    }),
  };
}

describe('Arm Focus', () => {
  it.each([8, 12] as const)('runs 60 sessions with a weekly limit of %i', (volume) => {
    const logs: ProgramSessionLog[] = [];
    const totals = [];
    for (let w = 1; w <= 12; w++) {
      const direct = { biceps: 0, triceps: 0 };
      let total = 0;
      for (let d = 0; d < 5; d++) {
        const session = armSession(logs.length, logs, { ...defaults, volume }, catalog)!;
        const { plan, week, selectedDay } = session;
        expect(week).toBe(w);
        expect(selectedDay.id).toBe(ARM_FOCUS.days[d].id);
        expect(plan.programSession?.sessionNumber).toBe(logs.length + 1);
        const steps = buildSteps(plan, catalog);
        expect(steps.reduce((t, s) => t + s.durationSec!, 0)).toBe(plan.estimatedDurationSec);
        expect(plan.estimatedDurationSec).toBeGreaterThanOrEqual(45 * 60);
        expect(plan.estimatedDurationSec).toBeLessThanOrEqual(60 * 60);
        for (const e of selectedDay.exercises) {
          expect(catalog.get(e.exerciseId)?.equipment).toEqual(['dumbbells']);
          expect(e.loadUnit).toBeTruthy();
          expect(session.exerciseTargets[e.exerciseId].targetWeightLb).toBeLessThanOrEqual(50);
          if (e.direct) direct[e.direct] += e.sets;
          total += e.sets;
        }
        if (w === 12)
          expect(selectedDay.exercises.map((e) => e.exerciseId)).toEqual(
            ARM_FOCUS.days[d].exercises.map((e) => e.exerciseId),
          );
        logs.unshift(finish(session));
      }
      totals.push(total);
      const expected = Math.min(
        volume,
        w === 11 ? volume - 3 : w === 1 || w === 12 ? 8 : w < 7 ? 10 : 12,
      );
      expect(direct).toEqual({ biceps: expected, triceps: expected });
    }
    expect(totals[10] / totals[9]).toBeLessThan(0.8);
    expect(totals[10] / totals[9]).toBeGreaterThan(0.55);
    expect(armSession(60, logs, defaults, catalog)).toBeNull();
  });

  it('requires all clean matching actuals, including both sides', () => {
    const e = ARM_FOCUS.days[1].exercises.at(-1)!;
    const log: ProgramExerciseLog = {
      exerciseId: e.exerciseId,
      targetWeightLb: 35,
      repRange: e.repRange,
      setsTarget: 3,
      unilateral: false,
      repsCompleted: [12, 12, 12],
      skippedSetIndexes: [],
      recommendation: '',
      actuals: Array.from({ length: 3 }, () => ({ weightLb: 25, loadUnit: 'each', clean: true })),
    };
    const next = (changes: Partial<ProgramExerciseLog> = {}, step = 5) =>
      armTarget(e, [{ ...log, ...changes }], step);
    expect(next().targetWeightLb).toBe(30);
    expect(next({}, 2.5).targetWeightLb).toBe(27.5);
    expect(next({ repsCompleted: [12, null, 12], skippedSetIndexes: [1] }).targetWeightLb).toBe(25);
    expect(next({ unilateral: true }).targetWeightLb).toBe(25);
    const both = {
      unilateral: true,
      repsCompleted: Array(6).fill(12),
      actuals: [...log.actuals!, ...log.actuals!],
    };
    expect(next(both).targetWeightLb).toBe(30);
    both.repsCompleted[5] = 11;
    expect(next(both).targetWeightLb).toBe(25);
    for (const change of [{ weightLb: 20 }, { clean: false }, { loadUnit: 'single' as const }]) {
      expect(
        next({ actuals: [...log.actuals!.slice(0, 2), { ...log.actuals![2]!, ...change }] })
          .targetWeightLb,
      ).toBe(25);
    }
    const miss = { ...log, repsCompleted: [6, 6, 5] };
    expect(armTarget(e, [miss, miss], 5).recommendation).toContain('lighter');
    expect(next({ actuals: log.actuals!.map((a) => ({ ...a!, weightLb: 50 })) })).toMatchObject({
      targetWeightLb: 50,
      repRange: { min: 12, max: 16 },
    });
  });

  it('keeps all rest choices consistent with the player', () => {
    for (const restSec of [0, 120, 150, 180] as const) {
      const { plan } = armSession(0, [], { ...defaults, restSec }, catalog)!;
      const steps = buildSteps(plan, catalog);
      const rests = steps.filter((s) => s.kind === 'rest').map((s) => s.durationSec);
      expect(rests).toContain(15);
      expect(rests).toContain(restSec || 90);
      expect(rests).toContain(restSec || 120);
      expect(steps.reduce((t, s) => t + s.durationSec!, 0)).toBe(plan.estimatedDurationSec);
      expect(plan.estimatedDurationSec).toBeLessThanOrEqual(3600);
    }
  });

  it('rehydrates v1 and rejects retries, recovery and empty attempts', async () => {
    const { selectProgram, appendLog, resetProgram } = useProgramStore.getState();
    resetProgram();
    const first = finish(armSession(0, [], defaults, catalog)!);
    const legacy = {
      activeProgramId: HYPERTROPHY_PROGRAM.id,
      sessionCursor: 7,
      selectedDayId: 'day-3',
      logs: [{ ...first, programId: HYPERTROPHY_PROGRAM.id }],
    };
    localStorage.setItem('reppr:program:v1', JSON.stringify({ state: legacy, version: 0 }));
    await useProgramStore.persist.rehydrate();
    selectProgram(ARM_FOCUS.id);
    appendLog({ ...first, optionalDay: true });
    appendLog({ ...first, exercises: [] });
    expect(useProgramStore.getState().armLogs).toHaveLength(0);
    appendLog(first);
    appendLog({ ...first, id: 'retry' });
    selectProgram(HYPERTROPHY_PROGRAM.id);
    await useProgramStore.persist.rehydrate();
    expect(useProgramStore.getState()).toMatchObject({ ...legacy, armLogs: [first] });
    resetProgram();
  });
});

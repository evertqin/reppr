import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EXERCISE_BY_ID } from '../src/data/exercises';
import { PlayerPage } from '../src/features/player/PlayerPage';
import { buildSteps } from '../src/features/player/machine';
import { estimateDurationSec } from '../src/features/generator';
import { createProgramPlan, HYPERTROPHY_PROGRAM } from '../src/features/program/model';
import { ARM_FOCUS } from '../src/features/program/armFocus';
import { usePlansStore } from '../src/features/history/store';
import { useProgramStore } from '../src/features/program/store';
import { useSettingsStore } from '../src/features/settings/store';
import type { WorkoutPlan } from '../src/domain/types';
import { setupEquipmentLabel, setupLoadLabel } from '../src/features/player/exerciseSetup';

let tick: (delta: number) => void;
vi.mock('../src/features/player/useTicker', () => ({
  useTicker: (_enabled: boolean, _hz: number, onTick: typeof tick) => { tick = onTick; },
}));
vi.mock('../src/features/player/useWakeLock', () => ({ useWakeLock: () => {} }));
vi.mock('../src/animation/registry', () => ({ ExerciseAnimation: () => <div>Demonstration</div> }));

function legacyPlan() {
  const day = HYPERTROPHY_PROGRAM.days[0];
  const plan = createProgramPlan({
    program: HYPERTROPHY_PROGRAM,
    day: {
      ...day,
      exercises: [
        { ...day.exercises[0], exerciseId: 'dumbbell-curl', startWeightLb: 35, sets: 2, restSec: 60 },
        { ...day.exercises[1], exerciseId: 'overhead-tricep-extension', startWeightLb: 25, sets: 2, restSec: 45 },
        { ...day.exercises[2], exerciseId: 'pushup', startWeightLb: 0, sets: 1, restSec: 30 },
      ],
    },
    week: 1, sessionNumber: 1,
    exerciseTargets: {},
  });
  // Exercise transitions in pre-upgrade saved workouts were only 20 seconds.
  plan.blocks[0].interItemRestSec = 20;
  return plan;
}

function mount(plan: WorkoutPlan) {
  usePlansStore.getState().upsertPlan(plan);
  render(
    <MemoryRouter initialEntries={[`/play/${plan.id}`]}>
      <Routes><Route path="/play/:planId" element={<PlayerPage />} /></Routes>
    </MemoryRouter>,
  );
}
const setup = () => within(screen.getByLabelText('Exercise setup'));
const advance = (ms: number) => act(() => tick(ms));

beforeEach(() => {
  usePlansStore.getState().clear();
  useProgramStore.getState().resetProgram();
  useSettingsStore.setState({ tvMode: true, ttsEnabled: false, beepsEnabled: false });
});
afterEach(cleanup);

describe('consistent programmed recovery', () => {
  it('uses outgoing exercise recovery for saved primary and customized rests and estimates the same duration', () => {
    const plan = legacyPlan();
    const steps = buildSteps(plan, EXERCISE_BY_ID);
    expect(steps.flatMap(s => s.kind === 'rest' ? [s.durationSec] : [])).toEqual([60, 60, 45, 45]);
    expect(estimateDurationSec(plan, EXERCISE_BY_ID)).toBe(steps.reduce((sum, s) => sum + (s.durationSec ?? 0), 0));
    expect(plan.blocks[0].interItemRestSec).toBe(20); // never mutate the stored plan
  });

  it('retains Arm Focus prescribed inter-exercise and side rest policies', () => {
    const plan = createProgramPlan({
      program: ARM_FOCUS,
      day: ARM_FOCUS.days[0],
      week: 1, sessionNumber: 1,
      exerciseTargets: {},
    });
    const steps = buildSteps(plan, EXERCISE_BY_ID);
    expect(steps.filter(s => s.kind === 'rest').map(s => s.durationSec)).toEqual(
      expect.arrayContaining([15, 90, 120, 150]),
    );
    expect(estimateDurationSec(plan, EXERCISE_BY_ID)).toBe(steps.reduce((sum, s) => sum + (s.durationSec ?? 0), 0));
  });

  it('preserves explicit non-program circuit transition timing', () => {
    const plan = legacyPlan();
    for (const item of plan.blocks[0].items) delete item.programmed;
    delete plan.programSession;
    plan.config.style = 'circuit';
    expect(buildSteps(plan, EXERCISE_BY_ID).filter(s => s.kind === 'rest').map(s => s.durationSec))
      .toEqual([60, 20, 45, 20]);
  });
});

describe('upcoming exercise setup in the player', () => {
  it('shows the first set before and during preparation, then the upcoming set/exercise and exact 60-second rests', () => {
    mount(legacyPlan());
    expect(setup().getByText('35 lb each')).toBeInTheDocument();
    expect(setup().getByText('1 of 2')).toBeInTheDocument();
    expect(setup().getByText('8-12 reps')).toBeInTheDocument();
    expect(setup().getByText('2 dumbbells')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(screen.getByRole('heading', { name: 'GET READY' })).toBeInTheDocument();
    expect(setup().getByText('35 lb each')).toBeInTheDocument();
    advance(3000);
    fireEvent.click(screen.getByRole('button', { name: 'Log 8 reps & continue' }));
    expect(screen.getByText('1:00')).toBeInTheDocument();
    expect(setup().getByText('2 of 2')).toBeInTheDocument();
    expect(setup().getByText('35 lb each')).toBeInTheDocument();
    advance(60000);
    fireEvent.click(screen.getByRole('button', { name: 'Log 8 reps & continue' }));
    expect(screen.getByText('1:00')).toBeInTheDocument();
    expect(setup().getByText('25 lb single')).toBeInTheDocument();
    expect(setup().getByText('1 dumbbell')).toBeInTheDocument();
    expect(setup().getByText('1 of 2')).toBeInTheDocument();
    advance(60000);
    fireEvent.click(screen.getByRole('button', { name: 'Log 8 reps & continue' }));
    advance(45000);
    fireEvent.click(screen.getByRole('button', { name: 'Log 8 reps & continue' }));
    expect(setup().getByText('Bodyweight')).toBeInTheDocument();
    expect(setup().getByText('No equipment')).toBeInTheDocument();
  });

  it('shows a carried calibration load on the next side and does not leak it to the following exercise', () => {
    const day = ARM_FOCUS.days[0];
    const plan = createProgramPlan({
      program: ARM_FOCUS,
      day: { ...day, exercises: [ { ...day.exercises[0], sets: 1 }, { ...day.exercises[1], sets: 1 } ] },
      week: 1, sessionNumber: 1, exerciseTargets: {},
    });
    mount(plan);
    expect(setup().getByText('25 lb single')).toBeInTheDocument();
    expect(setup().getByText('Right')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    advance(3000);
    fireEvent.click(screen.getByRole('button', { name: 'Increase load' }));
    fireEvent.click(screen.getByRole('button', { name: 'Log 8 reps & continue' }));
    expect(setup().getByText('30 lb single')).toBeInTheDocument();
    expect(setup().getByText('Left')).toBeInTheDocument();
    advance(15000);
    fireEvent.click(screen.getByRole('button', { name: 'Log 8 reps & continue' }));
    expect(setup().getByText('20 lb each')).toBeInTheDocument();
    expect(setup().queryByText('30 lb single')).not.toBeInTheDocument();
  });

  it('does not invent a weight or dumbbell count for an unprescribed Quick Workout', () => {
    const exercise = EXERCISE_BY_ID.get('dumbbell-curl')!;
    expect(setupLoadLabel(exercise)).toBe('Choose load');
    expect(setupEquipmentLabel(exercise, {
      kind: 'work', exerciseId: exercise.id, blockIndex: 0, itemIndex: 0, round: 1,
    })).toBe('Dumbbells');
  });
});

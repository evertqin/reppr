import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayerPage } from '../src/features/player/PlayerPage';
import { MyProgramPage } from '../src/features/program/MyProgramPage';
import { HYPERTROPHY_PROGRAM, createProgramPlan } from '../src/features/program/model';
import { useProgramStore } from '../src/features/program/store';
import { usePlansStore } from '../src/features/history/store';
import { useSettingsStore } from '../src/features/settings/store';

let tick: (delta: number) => void;
vi.mock('../src/features/player/useTicker', () => ({
  useTicker: (_enabled: boolean, _hz: number, onTick: typeof tick) => {
    tick = onTick;
  },
}));
vi.mock('../src/features/player/useWakeLock', () => ({ useWakeLock: () => {} }));
vi.mock('../src/animation/registry', () => ({ ExerciseAnimation: () => <div>Demonstration</div> }));

function makePlan(exerciseId = 'pushup', sets = 3) {
  const day = HYPERTROPHY_PROGRAM.days[0];
  return createProgramPlan({
    program: HYPERTROPHY_PROGRAM,
    day: {
      ...day,
      exercises: [
        { ...day.exercises[0], exerciseId, sets, restSec: 10, repRange: { min: 8, max: 12 } },
      ],
    },
    week: 1,
    sessionNumber: 1,
    exerciseTargets: {},
  });
}

function press(key: string, repeat = false) {
  fireEvent.keyDown(document.activeElement ?? document.body, { key, repeat });
  fireEvent.keyUp(document.activeElement ?? document.body, { key });
}

function advance(ms: number) {
  act(() => tick(ms));
}

function mountPlayer(plan = makePlan()) {
  usePlansStore.getState().upsertPlan(plan);
  render(
    <MemoryRouter initialEntries={[`/play/${plan.id}`]}>
      <Routes>
        <Route path="/play/:planId" element={<PlayerPage />} />
      </Routes>
    </MemoryRouter>,
  );
  return plan;
}

function start() {
  expect(screen.getByRole('button', { name: 'Start' })).toHaveFocus();
  press('Enter');
  advance(3000);
}

beforeEach(() => {
  usePlansStore.getState().clear();
  useProgramStore.getState().resetProgram();
  useSettingsStore.setState({ tvMode: true, ttsEnabled: false, beepsEnabled: false });
});
afterEach(cleanup);

describe('TV workout controls', () => {
  it('adjusts without advancing, logs exact reps and skips, and ignores held OK across transitions', () => {
    mountPlayer();
    start();
    expect(screen.getByRole('button', { name: 'Log 8 reps & continue' })).toHaveFocus();
    press('ArrowRight');
    press('ArrowRight');
    advance(120000);
    expect(screen.getByRole('button', { name: 'Log 10 reps & continue' })).toHaveFocus();
    press('Enter');
    expect(screen.getByRole('heading', { name: 'REST' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pause' })).toHaveFocus();
    press('Enter', true);
    expect(screen.queryByRole('button', { name: 'Resume' })).not.toBeInTheDocument();
    advance(10000);
    expect(screen.getByRole('button', { name: 'Log 10 reps & continue' })).toHaveFocus();
    press('Enter', true);
    expect(screen.queryByRole('heading', { name: 'REST' })).not.toBeInTheDocument();
    press('ArrowDown');
    expect(screen.getByRole('button', { name: 'Skip set' })).toHaveFocus();
    press('Enter');
    advance(10000);
    expect(screen.getByRole('button', { name: 'Log 10 reps & continue' })).toHaveFocus();
    press('ArrowLeft');
    press('Select');
    expect(screen.getByRole('heading', { name: 'Workout complete' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Home' })).toHaveFocus();
    const { logs, sessionCursor } = useProgramStore.getState();
    expect(logs).toHaveLength(1);
    expect(logs[0].exercises[0]).toMatchObject({
      repsCompleted: [10, null, 9],
      skippedSetIndexes: [1],
    });
    expect(sessionCursor).toBe(1);
  });

  it('preserves selected reps while paused and restores logging focus on resume', () => {
    mountPlayer();
    start();
    press('ArrowRight');
    press('ArrowDown');
    press('ArrowDown');
    expect(screen.getByRole('button', { name: 'Pause' })).toHaveFocus();
    press('Enter');
    expect(screen.getByRole('button', { name: 'Resume' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Log 9 reps & continue' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Skip set' }));
    advance(60000);
    press('Enter');
    expect(screen.getByRole('button', { name: 'Log 9 reps & continue' })).toHaveFocus();
    press('ArrowDown');
    press('ArrowUp');
    expect(screen.getByRole('button', { name: 'Log 9 reps & continue' })).toHaveFocus();
  });

  it('supports pointer controls and exact counts outside the target range with a zero lower bound', () => {
    mountPlayer(makePlan('pushup', 1));
    start();
    for (let i = 0; i < 10; i++) press('ArrowLeft');
    expect(screen.getByRole('button', { name: 'Decrease reps' })).toBeDisabled();
    for (let i = 0; i < 13; i++)
      fireEvent.click(screen.getByRole('button', { name: 'Increase reps' }));
    fireEvent.click(screen.getByRole('button', { name: 'Log 13 reps & continue' }));
    expect(useProgramStore.getState().logs[0].exercises[0].repsCompleted).toEqual([13]);
  });

  it('carries reps forward independently for each side of unilateral exercises', () => {
    mountPlayer(makePlan('single-arm-dumbbell-row', 2));
    start();
    press('ArrowRight');
    press('ArrowRight');
    press('Enter');
    advance(15000);
    expect(screen.getByRole('button', { name: 'Log 8 reps & continue' })).toHaveFocus();
    press('ArrowRight');
    press('Enter');
    advance(10000);
    expect(screen.getByRole('button', { name: 'Log 10 reps & continue' })).toHaveFocus();
    press('ArrowDown');
    press('Enter');
    advance(15000);
    expect(screen.getByRole('button', { name: 'Log 9 reps & continue' })).toHaveFocus();
    press('Enter');
    expect(useProgramStore.getState().logs[0].exercises[0].repsCompleted).toEqual([10, 9, null, 9]);
  });

  it('uses arrows to select rest controls and only skips rest after confirmation', () => {
    mountPlayer();
    start();
    press('Enter');
    press('ArrowRight');
    expect(screen.getByRole('button', { name: 'Skip rest' })).toHaveFocus();
    expect(screen.getByRole('heading', { name: 'REST' })).toBeInTheDocument();
    press('Enter');
    expect(screen.getByRole('button', { name: 'Log 8 reps & continue' })).toHaveFocus();
  });

  it('keeps the existing rep buttons and shortcuts when TV mode is off', () => {
    useSettingsStore.setState({ tvMode: false });
    mountPlayer();
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    advance(3000);
    expect(screen.getByRole('button', { name: 'Log and done' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Increase reps' })).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByRole('heading', { name: 'REST' })).toBeInTheDocument();
  });

  it('remembers TV mode and supports starting from My Program with the remote', () => {
    useSettingsStore.setState({ tvMode: false });
    render(
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<MyProgramPage />} />
          <Route path="/play/:planId" element={<PlayerPage />} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'TV mode: Off' }));
    expect(screen.getByRole('button', { name: 'TV mode: On' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(JSON.parse(localStorage.getItem('reppr:settings:v2')!).state.tvMode).toBe(true);
    expect(document.activeElement).toHaveTextContent('Start workout');
    press('Enter');
    expect(screen.getByText('Get ready')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pause' })).toHaveFocus();
  });
});

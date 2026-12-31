import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { EXERCISE_BY_ID } from '../src/data/exercises';
import { MyProgramPage } from '../src/features/program/MyProgramPage';
import { useProgramStore } from '../src/features/program/store';
import { usePlansStore } from '../src/features/history/store';
import { useSettingsStore } from '../src/features/settings/store';
import { ARM_FOCUS, armSession, defaults } from '../src/features/program/armFocus';
import { PlayerPage } from '../src/features/player/PlayerPage';
import { begin, guidedClock, guidedSets } from '../src/features/player/guided';

let tick: (delta: number) => void;
vi.mock('../src/features/player/useTicker', () => ({
  useTicker: (_enabled: boolean, _hz: number, onTick: typeof tick) => {
    tick = onTick;
  },
}));
vi.mock('../src/features/player/useWakeLock', () => ({ useWakeLock: () => {} }));
afterEach(() => {
  cleanup();
  useProgramStore.getState().resetProgram();
  usePlansStore.getState().clear();
});
function play() {
  useSettingsStore.setState({
    tvMode: true,
    manualLogging: false,
    ttsEnabled: false,
    beepsEnabled: false,
  });
  useProgramStore.getState().selectProgram(ARM_FOCUS.id);
  render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<MyProgramPage />} />
        <Route path="/play/:planId" element={<PlayerPage />} />
      </Routes>
    </MemoryRouter>,
  );
  fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const advance = (ms: number) => act(() => tick(ms));

it('moves through all 60 schedules at the prescribed tempo with rest and side transitions', () => {
  for (let cursor = 0; cursor < 60; cursor++) {
    const plan = armSession(cursor, [], defaults, EXERCISE_BY_ID)!.plan;
    const sets = guidedSets(plan, EXERCISE_BY_ID);
    let clock = guidedClock(begin(sets), 8000);
    for (const [index, set] of sets.entries()) {
      expect(clock.index).toBe(index);
      expect(clock.phase).toBe('work');
      expect(clock.remaining).toBe(
        set.reps * EXERCISE_BY_ID.get(set.exerciseId)!.tempoSecPerRep * 1000,
      );
      clock = guidedClock(clock, clock.remaining);
      if (set.rest) {
        expect(clock.phase).toBe('rest');
        expect(clock.remaining).toBe(set.rest);
        if (set.side === 'right') expect(clock.remaining).toBe(15000);
        clock = guidedClock(clock, set.rest);
      }
    }
    expect(clock.phase).toBe('finished');
  }
});
it('finishes untouched, holds the load and reviews once in place', () => {
  play();
  expect(screen.getByText('Get ready')).toBeTruthy();
  advance(8000);
  expect(screen.getByText('Rep 1 of 8')).toBeTruthy();
  advance(4000000);
  const pending = useProgramStore.getState().armLogs[0];
  expect(pending.guided).toBe('unconfirmed');
  expect(pending.exercises[0].skippedSetIndexes).toEqual([]);
  expect(pending.exercises[0].repsCompleted.every((r) => r === null)).toBe(true);
  click('Review sets');
  click('+ rep');
  click('− 5 lb');
  click('Mark form break');
  click('Next set');
  click('Skip set');
  click('Confirm all with changes');
  const [reviewed] = useProgramStore.getState().armLogs;
  expect(reviewed.id).toBe(pending.id);
  expect(reviewed.exercises[0].repsCompleted.slice(0, 2)).toEqual([9, null]);
  expect(reviewed.exercises[0].actuals?.[0]).toMatchObject({ weightLb: 20, clean: false });
  expect(reviewed.exercises[0].skippedSetIndexes).toEqual([1]);
  expect(usePlansStore.getState().sessions).toHaveLength(1);
  expect(useProgramStore.getState().armLogs).toHaveLength(1);
  click('Home');
  expect(screen.getByText(/Day 2 · Tuesday/)).toBeTruthy();
});
it('pauses, allows extra rest and replay, exits without saving', () => {
  play();
  click('Pause');
  advance(90000);
  click('Resume');
  advance(8000);
  click('Skip set');
  click('+30 s');
  expect(screen.getByText('0:45')).toBeTruthy();
  click('Repeat last set');
  advance(8000);
  expect(screen.getByText(/right side/)).toBeTruthy();
  click('Pause');
  click('Exit workout');
  expect(useProgramStore.getState().armLogs).toHaveLength(0);
});
it('requires explicit resume after a page freeze, including a disconnected interval', () => {
  play();
  advance(9200);
  fireEvent(document, new Event('freeze'));
  advance(60000);
  fireEvent(window, new Event('online'));
  expect(screen.getByText('Paused')).toBeTruthy();
  click('Resume');
  expect(screen.getByText('Rep 1 of 8')).toBeTruthy();
  advance(2800);
  expect(screen.getByText('Rep 2 of 8')).toBeTruthy();
});

it('runs another program day as practice with the correct single dumbbell cue', () => {
  useSettingsStore.setState({ manualLogging: false, ttsEnabled: false, beepsEnabled: false });
  useProgramStore.getState().selectDay('day-2');
  render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<MyProgramPage />} />
        <Route path="/play/:planId" element={<PlayerPage />} />
      </Routes>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getAllByRole('button', { name: 'Start workout' })[0]);
  expect(screen.getByText(/35 lb single · 8 reps/)).toBeTruthy();
  advance(4000000);
  expect(screen.getByText('Practice · schedule unchanged')).toBeTruthy();
  expect(useProgramStore.getState().sessionCursor).toBe(0);
  expect(useProgramStore.getState().logs).toHaveLength(0);
});

it('cancel leaves guided targets intact for bulk confirmation', () => {
  play();
  advance(4000000);
  click('Review sets');
  click('Skip set');
  click('Cancel');
  click('Confirm all as shown');
  expect(useProgramStore.getState().armLogs[0].exercises[0].repsCompleted[0]).toBe(8);
});

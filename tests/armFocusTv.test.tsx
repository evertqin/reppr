import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { PlayerPage } from '../src/features/player/PlayerPage';
import { MyProgramPage } from '../src/features/program/MyProgramPage';
import { useProgramStore } from '../src/features/program/store';
import { useSettingsStore } from '../src/features/settings/store';
import { ARM_FOCUS } from '../src/features/program/armFocus';

let tick: (delta: number) => void;
vi.mock('../src/features/player/useTicker', () => ({
  useTicker: (_enabled: boolean, _hz: number, onTick: typeof tick) => {
    tick = onTick;
  },
}));
vi.mock('../src/features/player/useWakeLock', () => ({ useWakeLock: () => {} }));

function key(...keys: string[]) {
  for (const k of keys)
    fireEvent.keyDown(document.activeElement!, { key: k === 'OK' ? 'Enter' : 'Arrow' + k });
}
afterEach(() => {
  cleanup();
  useSettingsStore.setState({ manualLogging: false });
  useProgramStore.getState().resetProgram();
});
it('selects by remote, saves actuals and optional effort, resumes and stops after 60', () => {
  useSettingsStore.setState({ tvMode: true, manualLogging: true, ttsEnabled: false, beepsEnabled: false });
  render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<MyProgramPage />} />
        <Route path="/play/:planId" element={<PlayerPage />} />
      </Routes>
    </MemoryRouter>,
  );
  key('Down', 'OK');
  expect(useProgramStore.getState().activeProgramId).toBe(ARM_FOCUS.id);
  expect(document.activeElement).toHaveTextContent('Start workout');
  key('OK', 'OK');
  act(() => tick(3000));
  expect(document.querySelector('.player-anim svg')).toBeNull();
  key('Up', 'Right', 'Up', 'OK', 'Down', 'Down', 'Right');
  expect(document.activeElement).toHaveTextContent('Log 9 reps');
  key('Down', 'Down', 'Down', 'OK', 'OK', 'OK', 'Up', 'Up', 'Up', 'OK');
  expect(screen.getByText('30 lb each')).toBeInTheDocument();
  expect(screen.getByText('0:15')).toBeInTheDocument();
  key('OK');
  act(() => tick(16000));
  expect(document.activeElement).toHaveTextContent('Resume');
  key('OK');
  act(() => tick(15000));
  key('Down', 'OK');
  act(() => tick(150));
  expect(screen.getByText('2:00')).toBeInTheDocument();
  for (let i = 0; i < 25 && !screen.queryByText('Workout complete'); i++) {
    act(() => tick(180000));
    key('OK');
  }
  const { armLogs } = useProgramStore.getState();
  expect(armLogs).toHaveLength(1);
  expect(armLogs[0].exercises[0].actuals?.[0]).toEqual({
    weightLb: 30,
    loadUnit: 'each',
    clean: true,
    repsLeft: 2,
  });
  expect(armLogs[0].exercises[0].skippedSetIndexes).toEqual([1]);
  key('OK');
  expect(screen.getByText(/Day 2 · Tuesday/)).toBeInTheDocument();
  act(() =>
    useProgramStore.setState({
      armLogs: Array.from({ length: 60 }, (_, i) => ({ ...armLogs[0], id: String(i) })),
    }),
  );
  expect(screen.getByText('12-Week Arm Focus complete')).toBeInTheDocument();
  expect(screen.queryByText('Start workout')).toBeNull();
});

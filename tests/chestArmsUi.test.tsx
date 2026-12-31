import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { CHEST_ARMS_ID } from '../src/domain/timing';
import { TvRepControls } from '../src/features/player/TvRepControls';
import { MyProgramPage } from '../src/features/program/MyProgramPage';
import { useProgramStore } from '../src/features/program/store';
import { useSettingsStore } from '../src/features/settings/store';

afterEach(() => {
  cleanup();
  useProgramStore.getState().resetProgram();
});

it('logs band levels instead of pounds and hides load for bodyweight sets', () => {
  const onComplete = vi.fn();
  render(
    <TvRepControls
      initialReps={10}
      disabled={false}
      initialLoad={{ weightLb: 0, loadUnit: 'each', band: 'medium', clean: true }}
      onComplete={onComplete}
    />,
  );
  fireEvent.click(screen.getByLabelText('Increase load'));
  expect(screen.getByText('heavy band')).toBeInTheDocument();
  fireEvent.click(screen.getByText(/Log 10 reps/));
  expect(onComplete).toHaveBeenCalledWith(10, expect.objectContaining({ band: 'heavy', weightLb: 0 }));
  cleanup();

  render(
    <TvRepControls
      initialReps={12}
      disabled={false}
      initialLoad={{ weightLb: 0, loadUnit: 'each', clean: true }}
      onComplete={onComplete}
    />,
  );
  expect(screen.queryByLabelText('Increase load')).toBeNull();
  expect(screen.getByText('Clean reps')).toBeInTheDocument();
});

it('shows the paired session overview without touching other program histories', () => {
  useSettingsStore.setState({ tvMode: false, manualLogging: false });
  useProgramStore.getState().selectProgram(CHEST_ARMS_ID);
  render(
    <MemoryRouter>
      <MyProgramPage />
    </MemoryRouter>,
  );
  expect(screen.getByText('Week 1 · Mon · Chest + arms A')).toBeInTheDocument();
  expect(screen.getByText(/Pair A · 2 rounds · rest 45 s/)).toBeInTheDocument();
  expect(screen.getByText(/A2 · Band Bent-Over Row · medium band × 10-15/)).toBeInTheDocument();
  expect(screen.getByText(/B2 · Incline Push-up · Bodyweight × 8-15/)).toBeInTheDocument();
  fireEvent.click(screen.getByText(/Easy 4-min finish · On/));
  expect(useProgramStore.getState().chestFinish).toBe(false);
  expect(screen.getByRole('button', { name: '12-Week Arm Focus' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '12-Week Hypertrophy' })).toBeInTheDocument();
  expect(useProgramStore.getState()).toMatchObject({ logs: [], armLogs: [], chestLogs: [] });
});

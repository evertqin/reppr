import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { ARM_FOCUS_ID, CHEST_ARMS_ID } from '../../domain/timing';
import { CHEST_ARMS_SESSIONS } from './chestArms';
import { defaults, type ArmSettings } from './armFocus';
import type { ProgramSessionLog } from './model';

interface ProgramStoreState {
  activeProgramId: string;
  armLogs: ProgramSessionLog[];
  armSettings: ArmSettings;
  /** Separate history and cursor for the 12-Week Chest & Arms program. */
  chestLogs: ProgramSessionLog[];
  chestFinish: boolean;
  setChestFinish: (finish: boolean) => void;
  configureArm: (changes: Partial<ArmSettings>) => void;
  selectProgram: (id: string) => void;
  sessionCursor: number;
  selectedDayId: string | null;
  logs: ProgramSessionLog[];
  selectDay: (dayId: string | null) => void;
  confirmGuided: (log: ProgramSessionLog) => void;
  appendLog: (log: ProgramSessionLog) => void;
  resetProgram: () => void;
}

const DEFAULT_PROGRAM_ID = 'hypertrophy-12w-v1';

export const useProgramStore = create<ProgramStoreState>()(
  persist(
    (set) => ({
      activeProgramId: DEFAULT_PROGRAM_ID,
      sessionCursor: 0,
      selectedDayId: null,
      logs: [],
      armLogs: [],
      armSettings: defaults,
      chestLogs: [],
      chestFinish: true,
      setChestFinish: (chestFinish) => set({ chestFinish }),
      configureArm: (changes) =>
        set((state) => ({ armSettings: { ...state.armSettings, ...changes } })),
      selectProgram: (activeProgramId) => set({ activeProgramId }),
      selectDay: (dayId) => set({ selectedDayId: dayId }),
      confirmGuided: (log) =>
        set((state) => {
          const key =
            log.programId === ARM_FOCUS_ID ? 'armLogs' : log.programId === CHEST_ARMS_ID ? 'chestLogs' : 'logs';
          const rows = state[key];
          if (log.guided !== 'confirmed' || rows[0]?.id !== log.id || rows[0].guided !== 'unconfirmed') return state;
          return { [key]: [log, ...rows.slice(1)] };
        }),
      appendLog: (log) =>
        set((state) => {
          // Arm logs contain one entry per completed lifting day. Their count is the cursor.
          if (log.programId === ARM_FOCUS_ID) {
            if (
              log.optionalDay ||
              log.sessionNumber !== state.armLogs.length + 1 ||
              log.sessionNumber > 60 ||
              (!log.guided && log.exercises.every((e) => e.repsCompleted.every((r) => r == null)))
            )
              return state;
            return { armLogs: [log, ...state.armLogs] };
          }
          if (log.programId === CHEST_ARMS_ID) {
            if (
              log.optionalDay ||
              log.sessionNumber !== state.chestLogs.length + 1 ||
              log.sessionNumber > CHEST_ARMS_SESSIONS ||
              (!log.guided && log.exercises.every((e) => e.repsCompleted.every((r) => r == null)))
            )
              return state;
            return { chestLogs: [log, ...state.chestLogs] };
          }
          if (
            log.programId !== DEFAULT_PROGRAM_ID ||
            (!log.optionalDay && log.sessionNumber !== state.sessionCursor + 1)
          )
            return state;
          return {
            logs: [log, ...state.logs],
            ...(!log.optionalDay && {
              sessionCursor: state.sessionCursor + 1,
              selectedDayId: null,
            }),
          };
        }),
      resetProgram: () =>
        set({
          activeProgramId: DEFAULT_PROGRAM_ID,
          armLogs: [],
          armSettings: defaults,
          chestLogs: [],
          chestFinish: true,
          sessionCursor: 0,
          selectedDayId: null,
          logs: [],
        }),
    }),
    { name: 'reppr:program:v1' },
  ),
);

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { key, starter, validate, type Template } from './programExchange';
export interface Measurement {
  date: string;
  value: number;
  units: 'cm' | 'in';
  state: 'flexed' | 'relaxed';
}
interface Editions {
  versions: Template[];
  active: string | null;
  measurements: Measurement[];
  select: (k: string | null) => void;
  save: (t: Template) => void;
  measure: (m: Measurement) => void;
}
export const useEditions = create<Editions>()(
  persist(
    (set, get) => ({
      versions: [],
      active: null,
      measurements: [],
      select: (active) => {
        if (active === null || get().versions.some((v) => key(v) === active)) set({ active });
      },
      save: (t) => {
        validate(t);
        const versions = get().versions;
        if (t.programId === starter.programId || versions.some((v) => key(v) === key(t)))
          throw Error('This revision already exists.');
        set({ versions: [...versions, t], active: key(t) });
      },
      measure: (m) => {
        if (
          !/^\d{4}-\d\d-\d\d$/.test(m.date) ||
          !Number.isFinite(m.value) ||
          m.value <= 0 ||
          m.value > 200
        )
          throw Error('Enter a valid date and measurement.');
        set({ measurements: [...get().measurements, m] });
      },
    }),
    { name: 'reppr:program-editions:v1' },
  ),
);

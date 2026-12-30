import { ARM_FOCUS } from './armFocus';
import { EXERCISE_BY_ID } from '../../data/exercises';
import type { ProgramDefinition } from './model';
export const LIMIT = 16000;
export const PREFIX = '#/program/import?plan=';
const idRule = /^[a-z][a-z0-9-]{0,63}$/;
export interface Lift {
  exerciseId: string;
  variant: 'standard';
  side: 'both' | 'right-left';
  sets: number;
  min: number;
  max: number;
  startWeightLb: number;
  loadUnit: 'single' | 'each';
  restSec: number;
}
export interface Template {
  schemaVersion: 1;
  catalogVersion: 1;
  programId: string;
  revision: number;
  name: string;
  progression: 'double-progression-v1';
  recovery: 'week-11-deload';
  days: { id: string; label: string; exercises: Lift[] }[];
}
export const starter: Template = {
  schemaVersion: 1,
  catalogVersion: 1,
  programId: ARM_FOCUS.id,
  revision: 1,
  name: ARM_FOCUS.name,
  progression: 'double-progression-v1',
  recovery: 'week-11-deload',
  days: ARM_FOCUS.days.map((d) => ({
    id: d.id,
    label: d.label,
    exercises: d.exercises.map((e) => ({
      exerciseId: e.exerciseId,
      variant: 'standard',
      side: EXERCISE_BY_ID.get(e.exerciseId)?.unilateral ? 'right-left' : 'both',
      sets: e.sets,
      min: e.repRange.min,
      max: e.repRange.max,
      startWeightLb: e.startWeightLb,
      loadUnit: e.loadUnit ?? 'each',
      restSec: e.restSec,
    })),
  })),
};
const obj = (x: unknown, keys: string): x is Record<string, unknown> =>
  !!x &&
  typeof x === 'object' &&
  !Array.isArray(x) &&
  Object.keys(x).length === keys.split(' ').length &&
  keys.split(' ').every((k) => Object.prototype.hasOwnProperty.call(x, k));
const num = (x: unknown, min: number, max: number) =>
  typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max;
const label = (x: unknown) =>
  typeof x === 'string' &&
  x.trim().length > 0 &&
  x.length <= 100 &&
  Array.from(x).every((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127);
const id = (x: unknown) => typeof x === 'string' && idRule.test(x);
export function validate(x: unknown): Template {
  if (
    !obj(x, 'schemaVersion catalogVersion programId revision name progression recovery days') ||
    x.schemaVersion !== 1 ||
    x.catalogVersion !== 1 ||
    !id(x.programId) ||
    !num(x.revision, 1, 99999) ||
    !label(x.name) ||
    x.progression !== 'double-progression-v1' ||
    x.recovery !== 'week-11-deload' ||
    !Array.isArray(x.days) ||
    x.days.length !== 5
  )
    throw Error('Unsupported or invalid program definition.');
  const days = new Set<unknown>();
  for (const d of x.days) {
    if (
      !obj(d, 'id label exercises') ||
      !id(d.id) ||
      days.has(d.id) ||
      !label(d.label) ||
      !Array.isArray(d.exercises) ||
      !d.exercises.length ||
      d.exercises.length > 12
    )
      throw Error('Invalid or duplicate day.');
    days.add(d.id);
    const ids = new Set<string>();
    for (const e of d.exercises) {
      if (
        !obj(e, 'exerciseId variant side sets min max startWeightLb loadUnit restSec') ||
        typeof e.exerciseId !== 'string' ||
        !EXERCISE_BY_ID.has(e.exerciseId) ||
        ids.has(e.exerciseId) ||
        e.variant !== 'standard' ||
        e.side !== (EXERCISE_BY_ID.get(e.exerciseId)?.unilateral ? 'right-left' : 'both') ||
        !num(e.sets, 1, 8) ||
        !num(e.min, 1, 40) ||
        !num(e.max, Number(e.min), 40) ||
        typeof e.startWeightLb !== 'number' ||
        !num(e.startWeightLb * 2, 0, 100) ||
        e.startWeightLb % 2.5 !== 0 ||
        (e.loadUnit !== 'each' && e.loadUnit !== 'single') ||
        !num(e.restSec, 15, 180)
      )
        throw Error('Unknown exercise or invalid prescription.');
      ids.add(e.exerciseId);
    }
  }
  return x as unknown as Template;
}
export function fromJSON(raw: string) {
  if (raw.length > 64000) throw Error('Program file too large.');
  return validate(JSON.parse(raw));
}
export function materialize(t: Template): ProgramDefinition {
  return {
    ...ARM_FOCUS,
    name: t.name,
    days: t.days.map((d) => ({
      ...ARM_FOCUS.days[0],
      id: d.id,
      label: d.label,
      focus: 'Follow the prescribed order and rests.',
      exercises: d.exercises.map((e) => ({
        exerciseId: e.exerciseId,
        sets: e.sets,
        startWeightLb: e.startWeightLb,
        loadUnit: e.loadUnit,
        repRange: { min: e.min, max: e.max },
        restSec: e.restSec,
        direct: ARM_FOCUS.days
          .flatMap((day) => day.exercises)
          .find((a) => a.exerciseId === e.exerciseId)?.direct,
      })),
    })),
  };
}
export function fragment(template: Template) {
  const t = validate(template);
  // Encode only the public template. Repeat column names/versioned rule identifiers are implicit.
  const compact = [
    1,
    t.catalogVersion,
    t.programId,
    t.revision,
    t.name,
    t.days.map((d) => [
      d.id,
      d.label,
      d.exercises.map((e) => [
        e.exerciseId,
        e.sets,
        e.min,
        e.max,
        e.startWeightLb,
        e.loadUnit,
        e.restSec,
      ]),
    ]),
  ];
  const bytes = new TextEncoder().encode(JSON.stringify(compact));
  if ((bytes.length * 4) / 3 > LIMIT)
    throw Error('Too large for a link. Export the JSON file instead.');
  return (
    PREFIX +
    btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')
  );
}
export function decode(code: string) {
  if (!code.length || code.length > LIMIT || !/^[a-zA-Z0-9_-]+$/.test(code))
    throw Error('Invalid transfer code.');
  const parsed: unknown = JSON.parse(
    new TextDecoder('utf-8', { fatal: true }).decode(
      Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
    ),
  );
  if (
    !Array.isArray(parsed) ||
    parsed.length !== 6 ||
    parsed[0] !== 1 ||
    !Array.isArray(parsed[5]) ||
    parsed[5].length !== 5
  )
    throw Error('Invalid transfer format.');
  const [schemaVersion, catalogVersion, programId, revision, name, rows] = parsed;
  const days = rows.map((d: unknown) => {
    if (!Array.isArray(d) || d.length !== 3 || !Array.isArray(d[2]) || d[2].length > 12)
      throw Error('Invalid transfer day.');
    return {
      id: d[0],
      label: d[1],
      exercises: d[2].map((e: unknown) => {
        if (!Array.isArray(e) || e.length !== 7) throw Error('Invalid transfer movement.');
        const [exerciseId, sets, min, max, startWeightLb, loadUnit, restSec] = e;
        return {
          exerciseId,
          sets,
          min,
          max,
          startWeightLb,
          loadUnit,
          restSec,
          variant: 'standard',
          side: EXERCISE_BY_ID.get(exerciseId)?.unilateral ? 'right-left' : 'both',
        };
      }),
    };
  });
  return validate({
    schemaVersion,
    catalogVersion,
    programId,
    revision,
    name,
    days,
    progression: 'double-progression-v1',
    recovery: 'week-11-deload',
  });
}
export const key = (t: Template) => t.programId + ':' + t.revision;

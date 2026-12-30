import { describe, expect, it } from 'vitest';
import {
  starter,
  fragment,
  PREFIX,
  decode,
  validate,
  fromJSON,
  LIMIT,
} from '../src/features/program/programExchange';
import { useEditions } from '../src/features/program/editionStore';
import fixture from '../shared/fixtures/arm-focus-v1.json';
describe('program definitions', () => {
  it('matches the exact bundled starter for native tooling', () =>
    expect(validate(fixture)).toEqual(JSON.parse(JSON.stringify(starter))));
  it('round-trips a unicode program entirely in the route fragment', () => {
    const t = { ...starter, name: '三角肌 💪', programId: 'my-plan' };
    expect(decode(fragment(t).slice(PREFIX.length))).toEqual(t);
  });
  it('rejects unsupported versions, shape drift, unknown ids, private data and excess inputs', () => {
    for (const patch of [
      { schemaVersion: 2 },
      { catalogVersion: 3 },
      { actuals: [] },
      { days: [] },
    ])
      expect(() => validate({ ...starter, ...patch })).toThrow();
    const t = structuredClone(starter);
    t.days[0].exercises[0].exerciseId = 'made-up';
    expect(() => validate(t)).toThrow();
    expect(() => decode('a'.repeat(LIMIT + 1))).toThrow();
    expect(() => fromJSON(' '.repeat(64001))).toThrow();
  });
  it('never overwrites conflicting revisions; old versions remain selectable', () => {
    const t = { ...starter, programId: 'test-plan' };
    const s = useEditions.getState();
    s.save(t);
    const a = useEditions.getState();
    expect(() => s.save({ ...t, name: 'collision' })).toThrow();
    expect(useEditions.getState()).toBe(a);
    s.save({ ...t, revision: 2, name: 'revision two' });
    s.select('test-plan:1');
    expect(useEditions.getState().active).toBe('test-plan:1');
    s.select(null);
    expect(useEditions.getState().active).toBe(null);
  });
});

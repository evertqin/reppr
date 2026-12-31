import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { coverage } from '../tools/demos/coverage';
import { parseManifest } from '../src/animation/resolveDemo';

const pack = parseManifest(
  JSON.parse(readFileSync('tests/fixtures/demo-pilot-manifest.json', 'utf8')),
);
it('counts exact scheduled variants once across both programs', () => {
  const report = coverage(pack);
  expect(report).toMatchObject({ movements: 34, variants: 44, video: 3, stillOnly: 0 });
  expect(report.rows[0]).toMatchObject({
    id: 'heavy-dumbbell-lateral-raise',
    firstDay: 1,
    appearances: 48,
    kind: 'video',
  });
  expect(
    report.rows.filter((r) => r.id === 'single-arm-neutral-grip-row').map((r) => r.side),
  ).toEqual(['right', 'left']);
  expect(report.rows.find((r) => r.id === 'dumbbell-row')?.kind).toBe('instructions');
  expect(report.video + report.svg + report.instructions + report.stillOnly).toBe(report.variants);
  expect(coverage({ ...pack, entries: [] }).video).toBe(0);
});

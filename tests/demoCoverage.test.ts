import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { coverage } from '../tools/demos/coverage';
import { parseManifest } from '../src/animation/resolveDemo';

const pack = parseManifest(
  JSON.parse(readFileSync('tests/fixtures/demo-pilot-manifest.json', 'utf8')),
);
it('counts exact scheduled variants once across the built-in programs', () => {
  const report = coverage(pack);
  expect(report).toMatchObject({ movements: 56, variants: 70, video: 3, stillOnly: 0 });
  const original = report.rows.filter((r) => r.programs.some((p) => p !== 'chest-arms-12w-v1'));
  expect([new Set(original.map((r) => r.id)).size, original.length]).toEqual([34, 44]);
  expect(report.rows.find((r) => r.id === 'band-curl')).toMatchObject({ variant: 'band', appearances: 24 });
  expect(report.rows.find((r) => r.id === 'incline-pushup')?.variant).toBe('bodyweight');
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

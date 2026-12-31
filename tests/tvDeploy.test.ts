import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
// @ts-expect-error CLI entry point is native ESM.
import { install, reviewed, target } from '../scripts/tv.mjs';

const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const config = {
  serial: '192.168.1.20:40615',
  identity: 'screen',
  signer: 'pin',
  apkSha256: hash(readFileSync('package.json')),
};
const devices = config.serial + '\tdevice';
function mock(rows = devices, id = 'screen') {
  const calls: string[] = [];
  function adb(...args: string[]) {
    const line = args.join(' ');
    calls.push(line);
    if (line === 'devices') return rows;
    if (line.endsWith('ro.serialno')) return id;
    if (line.endsWith('ro.build.characteristics')) return 'tv';
    if (line.includes('pm list')) return 'package:io.github.evertqin.reppr.debug';
    if (line.includes('pm path')) return 'package:/data/app/current/base.apk';
    if (line.includes('install -r')) return 'Success';
    return '';
  }
  return { adb, calls };
}
it('requires a unique live LAN endpoint and known hardware serial', () => {
  for (const rows of [
    devices + '\nother device',
    devices.replace('40615', '1111'),
    devices.replace('device', 'offline'),
    devices.replace('device', 'unauthorized'),
  ])
    expect(() => target(config, mock(rows).adb)).toThrow();
  expect(() => target(config, mock(devices, 'different').adb)).toThrow();
  expect(() => target({ ...config, serial: '8.8.8.8:123' }, mock().adb)).toThrow();
});
it('checks the installed signer and never uninstalls', () => {
  const { adb, calls } = mock();
  expect(() =>
    install(config, adb, 'package.json', 'work', (file: string) => {
      if (file.endsWith('installed.apk')) throw Error('signer');
    }),
  ).toThrow('signer');
  expect(calls.some((x) => x.includes('install '))).toBe(false);
  install(config, adb, 'package.json', 'work', () => '1');
  expect(calls.filter((x) => x.includes('install '))).toEqual([
    '-s ' + config.serial + ' install -r package.json',
  ]);
});

function evidence(status = 'passed') {
  const files: Record<string, Buffer> = {};
  function put(name: string, data: unknown) {
    files[name] = Buffer.from(JSON.stringify(data));
    return hash(files[name]);
  }
  const result = put('result.json', {
    serial: 'emulator-5580',
    avd: 'REPPR_Preview',
    status: 'recorded',
    fixtureVersion: 1,
    fallback: true,
    durationSeconds: 63,
    manifestVersion: 'empty',
    api: '34',
    image: 'tv',
    revision: 'test',
    apkSha256: put('candidate.apk', 1),
    testApkSha256: put('candidate-test.apk', 2),
    captureSha256: put('workout.mp4', 3),
    originalCaptureSha256: put('workout.webm', 4),
    assets: [],
    manifestSha256: put('manifest.json', { schemaVersion: 1, version: 'empty', entries: [] }),
  });
  const events = put(
    'events.json',
    [
      'Three-movement pilot',
      'Lateral Raise',
      'Paused',
      'Log 13 reps',
      'Next up',
      'Tricep',
      'Skip set',
      'Next up',
      'Curl',
      'Workout complete',
      '2 of 3 entries logged',
      'persisted-summary',
    ].map((event, i) => ({ event, elapsedMs: i * 5000 })),
  );
  const pin = put('review.json', {
    status,
    normalSpeed: true,
    boundaries: true,
    transitions: true,
    reviewer: 'fixture',
    notes: put('review.md', 'fixture notes'),
    'result.json': result,
    'events.json': events,
    'instrumentation.txt': put('instrumentation.txt', 'OK (1 test)'),
  });
  return { files, verify: () => reviewed((name: string) => files[name], pin) };
}
it('blocks absent, failed, incomplete or changed evidence', () => {
  expect(evidence().verify().status).toBe('recorded');
  expect(evidence('failed').verify).toThrow();
  for (const file of Object.keys(evidence().files)) {
    const { files, verify } = evidence();
    files[file] = Buffer.from('changed');
    expect(verify).toThrow();
    delete files[file];
    expect(verify).toThrow();
  }
});

it('rechecks target identity immediately before install', () => {
  const { adb, calls } = mock();
  let reads = 0;
  const swapped = (...args: string[]) => {
    if (args.includes('ro.serialno') && ++reads > 1) return 'other';
    return adb(...args);
  };
  expect(() => install(config, swapped, 'package.json', 'work', () => '1')).toThrow('identity');
  expect(calls.some((line) => line.includes('install '))).toBe(false);
});

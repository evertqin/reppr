import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { AVD, SERIAL, validateMedia } from './tv-preview.mjs';

const app = 'io.github.evertqin.reppr.debug';
const activity = 'io.github.evertqin.reppr.MainActivity';
const sdk = process.env.ANDROID_HOME || resolve('work/android/sdk');
const tools = join(sdk, 'build-tools/37.0.0');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
function check(ok, message) {
  if (!ok) throw Error(message);
}
function run(file, args, binary = false) {
  return execFileSync(file, args, {
    windowsHide: true,
    timeout: 90000,
    maxBuffer: 16 * 1024 * 1024,
    encoding: binary ? 'buffer' : 'utf8',
  });
}

export function reviewed(read, pin) {
  const digest = (name) => hash(read(name));
  const json = (name) => JSON.parse(read(name).toString());
  const review = json('review.json');
  check(
    digest('review.json') === pin &&
      review.status === 'passed' &&
      review.normalSpeed === true &&
      review.boundaries === true &&
      review.transitions === true &&
      review.reviewer?.trim() &&
      read('review.md').length &&
      review.notes === digest('review.md'),
    'Missing or failed visual review',
  );
  for (const name of ['result.json', 'events.json', 'instrumentation.txt'])
    check(review[name] === digest(name), 'Unreviewed ' + name);
  const r = json('result.json');
  const manifest = json('manifest.json');
  check(
    r.status === 'recorded' &&
      r.serial === SERIAL &&
      r.avd === AVD &&
      r.fixtureVersion === 1 &&
      r.fallback === (manifest.entries.length === 0) &&
      r.durationSeconds >= 30 &&
      r.manifestVersion === manifest.version &&
      r.api &&
      r.image &&
      r.revision,
    'Incomplete preview or withheld clip',
  );
  for (const [name, expected] of Object.entries({
    'candidate.apk': r.apkSha256,
    'candidate-test.apk': r.testApkSha256,
    'workout.mp4': r.captureSha256,
    'workout.webm': r.originalCaptureSha256,
    'manifest.json': r.manifestSha256,
  }))
    check(read(name).length && digest(name) === expected, 'Stale ' + name);
  const assets = validateMedia(manifest, read);
  check(JSON.stringify(assets) === JSON.stringify(r.assets), 'Asset inventory mismatch');
  const events = json('events.json');
  const expected = [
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
  ];
  let previous = -1;
  for (const { event, elapsedMs } of events) {
    check(Number.isInteger(elapsedMs) && elapsedMs >= previous, 'Invalid event timing');
    previous = elapsedMs;
    if (event === expected[0]) expected.shift();
  }
  check(
    !expected.length &&
      previous <= r.durationSeconds * 1000 &&
      /OK \(1 test\)/.test(read('instrumentation.txt').toString()),
    'Incomplete pilot journey',
  );
  return r;
}

export function target(config, adb) {
  const { serial, identity } = config;
  const match = /^(10\.\d+|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+:([1-9]\d{0,4})$/.exec(
    serial,
  );
  check(
    match &&
      +match[2] <= 65535 &&
      serial
        .split(':')[0]
        .split('.')
        .every((n) => +n <= 255 && String(+n) === n) &&
      identity &&
      identity !== 'unknown',
    'Configure an explicit private LAN target and hardware serial',
  );
  const rows = adb('devices')
    .trim()
    .split(/\r?\n/)
    .filter((s) => s && !s.startsWith('List of devices attached'));
  check(
    rows.length === 1 && rows[0].trim().split(/\s+/).join(' ') === serial + ' device',
    'Missing, changed or ambiguous device',
  );
  const device = (...args) => adb('-s', serial, ...args);
  check(
    device('shell', 'getprop', 'ro.serialno').trim() === identity &&
      device('shell', 'getprop', 'ro.build.characteristics').includes('tv'),
    'Unexpected TV identity',
  );
  return device;
}

function inspect(file, signer) {
  const badging = run(join(tools, 'aapt.exe'), ['dump', 'badging', file]);
  const version = /^package: name='([^']+)' versionCode='(\d+)'/m.exec(badging);
  check(version?.[1] === app && badging.includes('application-debuggable'), 'Unexpected APK');
  const cert = run('java', [
    '-jar',
    join(tools, 'lib/apksigner.jar'),
    'verify',
    '--print-certs',
    file,
  ]);
  const signatures = [
    ...cert.matchAll(/^Signer #\d+ certificate SHA-256 digest: ([0-9a-f]{64})\r?$/gm),
  ];
  check(signatures.length === 1 && signatures[0][1] === signer, 'Signing identity mismatch');
  return version[2];
}

export function install(config, adb, apk, output, verify = inspect) {
  const version = verify(apk, config.signer);
  let device = target(config, adb);
  const packages = device('shell', 'pm', 'list', 'packages', app).split(/\s+/);
  if (packages.includes('package:' + app)) {
    const remote = device('shell', 'pm', 'path', app).trim();
    check(/^package:\/data\/app\/[^\s]+\/base\.apk$/.test(remote), 'Unrecognized package path');
    const installed = join(output, 'installed.apk');
    device('pull', remote.slice(8), installed);
    verify(installed, config.signer);
  }
  device = target(config, adb);
  check(hash(readFileSync(apk)) === config.apkSha256, 'APK changed before install');
  check(/\bSuccess\b/.test(device('install', '-r', apk)), 'Update rejected');
  return { device, version };
}

function main(action) {
  check(
    ['deploy', 'connect', 'launch', 'test', 'screenshot', 'logs'].includes(action),
    'Unknown TV command',
  );
  const config = JSON.parse(readFileSync('work/android/target.json', 'utf8'));
  const adb = (...args) =>
    run(join(sdk, 'platform-tools/adb.exe'), args, args.includes('exec-out'));
  const output = resolve('work/android/deploy', String(Date.now()));
  mkdirSync(output, { recursive: true });
  let device, version, apkSha256;
  if (action === 'deploy') {
    const base = resolve(config.preview);
    const r = reviewed((name) => readFileSync(join(base, name)), config.reviewSha256);
    apkSha256 = r.apkSha256;
    ({ device, version } = install(
      { ...config, apkSha256: r.apkSha256 },
      adb,
      join(base, 'candidate.apk'),
      output,
    ));
  } else {
    if (action === 'connect') {
      // Validate the LAN address before connecting. Recheck identity after connection.
      target(config, (...args) => {
        if (args[0] === 'devices') adb('connect', config.serial);
        return adb(...args);
      });
      return;
    }
    device = target(config, adb);
  }
  if (['deploy', 'launch', 'test'].includes(action)) {
    const started = device('shell', 'am', 'start', '-W', '-n', app + '/' + activity);
    check(/Status: ok/.test(started), 'Launch failed');
    device('shell', 'sleep', '2');
  }
  if (action === 'deploy') {
    const details = device('shell', 'dumpsys', 'package', app);
    check(/versionCode=(\d+)\b/.exec(details)?.[1] === version, 'Installed version mismatch');
  }
  const pid = device('shell', 'pidof', app).trim();
  check(/^\d+$/.test(pid), 'App is not running');
  if (action !== 'logs') {
    const focus = device('shell', 'dumpsys', 'window', 'windows')
      .split('\n')
      .find((x) => x.includes('mCurrentFocus'));
    check(focus?.includes(app + '/'), 'REPPR is not foreground');
    const png = device('exec-out', 'screencap', '-p');
    check(png.subarray(1, 4).toString() === 'PNG', 'Screenshot failed');
    writeFileSync(join(output, 'home.png'), png);
  }
  const logs = device('logcat', '-d', '--pid=' + pid, '-t', '300');
  writeFileSync(join(output, 'app.log'), logs);
  check(
    !logs.includes('FATAL EXCEPTION') && device('shell', 'pidof', app).trim() === pid,
    'Startup crash',
  );
  writeFileSync(
    join(output, 'report.json'),
    JSON.stringify({
      action,
      app,
      version,
      apkSha256,
      review: config.reviewSha256,
      status: 'passed',
    }),
  );
  console.log(output);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main(process.argv[2]);

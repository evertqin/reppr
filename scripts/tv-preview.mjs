import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, lstatSync, writeFileSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const SERIAL = 'emulator-5580';
export const AVD = 'REPPR_Preview';
const APP = 'io.github.evertqin.reppr.debug';
const PACKAGE = APP + '.test';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isolated = path.join(root, 'work', 'android');
const sdk = path.join(isolated, 'sdk');
const adb = path.join(sdk, 'platform-tools', 'adb.exe');
const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const fileHash = (file) => sha256(readFileSync(file));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const env = { ...process.env, ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk,
  ANDROID_USER_HOME: path.join(isolated, 'tv-home'), ANDROID_AVD_HOME: path.join(isolated, 'avd-home'),
  GRADLE_USER_HOME: path.join(isolated, 'gradle-home'), ANDROID_ADB_SERVER_PORT: '5049',
  ADB_SERVER_SOCKET: 'tcp:localhost:5049' };
delete env.ANDROID_SERIAL;

function requireCondition(ok, message) { if (!ok) throw new Error(message); }

export async function waitForDisconnect(list, pause = sleep) {
  for (let i = 0; i < 60; i++) {
    if (!list().includes(SERIAL)) return;
    await pause(250);
  }
  throw Error('Preview emulator did not disconnect');
}

export function checkedTarget(devices, avdName, serial = SERIAL) {
  requireCondition(serial === SERIAL, 'Only the dedicated preview emulator is permitted');
  const rows = devices.trim().split(/\r?\n/).filter(line =>
    line.trim() && !line.startsWith('List of devices attached') && !line.startsWith('*'));
  requireCondition(rows.length === 1 && rows[0].split(/\s+/)[0] === SERIAL &&
    rows[0].split(/\s+/)[1] === 'device', 'Refusing physical, offline, missing or ambiguous adb targets');
  requireCondition(avdName.replace(/\r/g, '').trim() === AVD + '\nOK', 'Unexpected emulator AVD identity');
  return SERIAL;
}

export function validateMedia(manifest, resolveAsset) {
  requireCondition(manifest && manifest.schemaVersion === 1 &&
    /^[a-zA-Z0-9._-]{1,80}$/.test(manifest.version) && Array.isArray(manifest.entries),
    'Invalid manifest');
  const assets = new Map();
  const keys = new Set();
  let sum = 0;
  for (const row of manifest.entries) {
    const id = [row.exerciseId, row.variant, row.equipment, row.side].join('/');
    requireCondition(!keys.has(id) && /^[a-z0-9-]+$/.test(row.exerciseId) &&
      ['each','single'].includes(row.variant) && row.equipment === 'dumbbells' &&
      ['both','left','right'].includes(row.side), 'Invalid or duplicate demo identity');
    keys.add(id);
    requireCondition([540,720].includes(row.width) && row.width === row.height &&
      Number.isInteger(row.frames) && row.frames > 0 && Number.isInteger(row.durationMs) &&
      row.frames * 1000 === row.durationMs * 30, 'Invalid media geometry or timing');
    for (const [kind, dir, ext] of [['video', 'videos', 'mp4'], ['poster', 'thumbnails', 'png']]) {
      const asset = row[kind];
      requireCondition(asset && /^[0-9a-f]{64}$/.test(asset.sha256) &&
        asset.path === dir + '/' + asset.sha256 + '.' + ext &&
        Number.isInteger(asset.bytes) && asset.bytes > 0 && asset.bytes <= 1536*1024, 'Invalid media path/size');
      sum += asset.bytes;
      requireCondition(sum <= 5*1024*1024, 'Pilot pack too large');
      const content = resolveAsset(asset.path);
      requireCondition(content.length === asset.bytes && sha256(content) === asset.sha256,
        'Changed or incomplete asset: ' + asset.path);
      assets.set(asset.path, asset);
    }
  }
  return [...assets.values()];
}

export function validateCapture(probe, minimumSeconds = 30) {
  const video = probe?.streams?.find(x => x.codec_type === 'video');
  requireCondition(video?.codec_name === 'h264' && video.pix_fmt === 'yuv420p' &&
    video.width === 1920 && video.height === 1080 &&
    Number.isFinite(Number(probe.format?.duration)) && Number(probe.format.duration) >= minimumSeconds,
    'Incomplete or invalid preview capture');
}

function command(binary, args, options = {}) {
  const r = spawnSync(binary, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, env,
    cwd: root, windowsHide: true, ...options });
  if (r.error || r.status !== 0) throw new Error([binary, ...args].join(' ') + '\n' +
    (r.error?.message ?? '') + '\n' + r.stdout + '\n' + r.stderr);
  return r.stdout.trim();
}
const server = (...args) => command(adb, ['-P','5049', ...args]);
function singleTargetDevice() {
  const devices = server('devices', '-l');
  // Do not even query an emulator unless the only listed target is the expected serial.
  const rows = devices.trim().split(/\r?\n/).filter(line => line.trim() && !line.startsWith('List of devices attached') && !line.startsWith('*'));
  requireCondition(rows.length === 1 && rows[0].split(/\s+/)[0] === SERIAL &&
    rows[0].split(/\s+/)[1] === 'device', 'Refusing any physical, offline, absent or ambiguous device');
  return checkedTarget(devices, server('-s', SERIAL, 'emu', 'avd', 'name'));
}
const device = (...args) => { singleTargetDevice(); return server('-s', SERIAL, ...args); };

function parseArgs(args) {
  const result = {};
  for (let i=0; i<args.length; i++) {
    const key = args[i];
    if (key === '--missing-clip' || key === '--empty' || key === '--boot') result[key.slice(2)] = true;
    else if (['--apk','--test-apk','--manifest'].includes(key) && args[i+1]) result[key.slice(2)] = args[++i];
    else throw new Error('Unrecognized or incomplete argument: ' + key);
  }
  requireCondition(!(result.empty && result.manifest), 'Choose --empty or --manifest, not both');
  requireCondition(!result['missing-clip'] || !result.empty, 'Missing-clip case requires media');
  requireCondition(Boolean(result.apk) === Boolean(result['test-apk']), 'Supply both APK files or build once');
  return result;
}

export async function run(args) {
  const opts = parseArgs(args);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const output = path.join(isolated, 'runs', stamp, 'preview');
  mkdirSync(output, { recursive: true });
  const resultFile = path.join(output,'result.json');
  const result = { status: 'failed', review: 'pending', serial: SERIAL, adbPort: 5049, avd: AVD, fixtureVersion: 1,
    revision: command('git',['rev-parse','HEAD']), workTree: command('git',['status','--short']) };
  let recorder = false, startedAvd = false;
  try {
    const gradle = path.join(root, 'android', 'gradlew.bat');
    if (!opts.apk) command('cmd.exe', ['/d','/c', gradle, 'assembleDebug','assembleDebugAndroidTest'], { cwd: path.join(root,'android') });
    const sourceApk = path.resolve(root, opts.apk ?? 'android/app/build/outputs/apk/debug/app-debug.apk');
    const sourceTest = path.resolve(root, opts['test-apk'] ?? 'android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk');
    const apk = path.join(output,'candidate.apk'), testApk = path.join(output,'candidate-test.apk');
    copyFileSync(sourceApk, apk); copyFileSync(sourceTest, testApk);
    const apkEntries = command('jar',['tf',apk]).split(/\r?\n/);
    const abis = [...new Set(apkEntries.map(x => /^lib\/([^/]+)\//.exec(x)?.[1]).filter(Boolean))];
    result.apkSha256 = fileHash(apk); result.testApkSha256 = fileHash(testApk); result.apkAbis = abis;
    const manifestPath = opts.empty ? null : path.resolve(root, opts.manifest ?? 'public/demos/manifest.json');
    const content = manifestPath ? readFileSync(manifestPath) :
      Buffer.from(JSON.stringify({schemaVersion: 1, version: 'empty-preview', entries: []}));
    const manifest = JSON.parse(content.toString('utf8'));
    let base = manifestPath ? realpathSync(path.dirname(manifestPath)) : null;
    const getAsset = (relative) => {
      const p = path.join(base,relative);
      requireCondition(existsSync(p) && lstatSync(p).isFile() && !lstatSync(p).isSymbolicLink(), 'Missing media: ' + relative);
      requireCondition(path.relative(base,realpathSync(p)) === relative.split('/').join(path.sep), 'Unsafe asset: ' + relative);
      return readFileSync(p);
    };
    const assets = validateMedia(manifest, getAsset);
    requireCondition(!opts['missing-clip'] || assets.length > 0, 'No clip available for fallback case');
    result.manifestSha256 = sha256(content); result.manifestVersion = manifest.version; result.assets = assets;
    result.fallback = !!opts['missing-clip'] || assets.length === 0;
    writeFileSync(path.join(output,'manifest.json'),content);
    for (const asset of assets) {
      const local = path.join(output,asset.path); mkdirSync(path.dirname(local),{recursive:true}); writeFileSync(local,getAsset(asset.path));
    }
    command('ffmpeg',['-version']); command('ffprobe',['-version']);
    server('start-server');
    if (opts.boot && !server('devices').includes(SERIAL)) {
      requireCondition(server('devices').trim() === 'List of devices attached', 'ADB server has other devices');
      const emulator = path.join(sdk,'emulator','emulator.exe');
      requireCondition(command(emulator,['-list-avds']).split(/\r?\n/).includes(AVD), 'Preview AVD missing');
      const launch = spawn(emulator,['-avd',AVD,'-port','5580','-no-window','-no-audio','-no-snapshot','-gpu','swiftshader_indirect','-no-boot-anim'],{env, windowsHide:true,stdio:'ignore'});
      launch.unref(); startedAvd = true;
      for(let n=0;n<120;n++) {
        if(server('devices').includes(SERIAL+'\tdevice')) break;
        await sleep(1000);
      }
    }
    singleTargetDevice();
    for(let n=0;n<120;n++){
      if(device('shell','getprop','sys.boot_completed') === '1') break;
      await sleep(1000);
    }
    requireCondition(device('shell','getprop','sys.boot_completed') === '1','AVD boot timed out');
    result.api = device('shell','getprop','ro.build.version.sdk');
    result.image = device('shell','getprop','ro.build.fingerprint');
    result.deviceAbis = device('shell','getprop','ro.product.cpu.abilist').split(',');
    requireCondition(abis.length === 0 || (abis.some(x=>result.deviceAbis.includes(x)) &&
      abis.some(x=>['arm64-v8a','armeabi-v7a'].includes(x))), 'Candidate APK is not universal for emulator and ARM TV');
    requireCondition(device('shell','wm','size').includes('1920x1080'), 'Preview must be 1920x1080');
    device('install','-r',apk); device('install','-r',testApk);
    requireCondition(device('shell','pm','clear',APP) === 'Success','Could not initialize isolated synthetic app');
    result.networkCondition = 'Local files only; SMB source disconnected. TV system image uses emulated Ethernet; no claim of OS-wide network isolation.';
    const upload = (local, name) => {
      const tmp = '/data/local/tmp/reppr-preview-' + stamp + '-' + path.basename(name);
      device('push',local,tmp);
      device('shell','run-as',APP,'mkdir','-p','files/demos/'+path.posix.dirname(name));
      device('shell','run-as',APP,'cp',tmp,'files/demos/'+name);
      device('shell','rm','-f',tmp);
    };
    for (const asset of assets) {
      if (opts['missing-clip'] && asset.path.endsWith('.mp4') &&
          asset.path === assets.find(a=>a.path.endsWith('.mp4'))?.path) continue;
      upload(path.join(output,asset.path),asset.path);
    }
    upload(path.join(output,'manifest.json'),'manifest.json');
    requireCondition(fileHash(apk) === result.apkSha256,'APK changed before recording');
    const webm = path.join(output,'workout.webm'), mp4 = path.join(output,'workout.mp4');
    const captureStart = Date.now();
    const reply = device('emu','screenrecord','start','--time-limit','120',webm);
    requireCondition(!/KO:|error|failed/i.test(reply),'Emulator recorder start failed: '+reply);
    recorder = true;
    const events = device('shell','am','instrument','-w','-e','class','io.github.evertqin.reppr.PilotPreviewTest',
      PACKAGE+'/androidx.test.runner.AndroidJUnitRunner');
    writeFileSync(path.join(output,'instrumentation.txt'),events);
    const lines = events.split(/\r?\n/);
    const elapsed = lines.filter(line=>line.includes('INSTRUMENTATION_STATUS: reppr_elapsed_ms=')).map(x=>Number(x.split('=')[1]));
    const labels = lines.filter(line=>line.startsWith('INSTRUMENTATION_STATUS: reppr_event=')).map(x=>x.slice(x.indexOf('=')+1));
    writeFileSync(path.join(output,'events.json'),JSON.stringify(labels.map((event,i)=>({event, elapsedMs:elapsed[i]})),null,2));
    device('emu','screenrecord','stop'); recorder = false;
    const captureSeconds = (Date.now()-captureStart)/1000;
    requireCondition(/OK \(1 test\)/.test(events) && labels.includes('persisted-summary'),'Pilot UI test failed');
    for(let i=0;i<30 && !existsSync(webm);i++) await sleep(500);
    requireCondition(existsSync(webm),'No original recording from emulator');
    command('ffmpeg',['-v','error','-i',webm,'-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','-an',mp4]);
    const probe = JSON.parse(command('ffprobe',['-v','error','-show_streams','-show_format','-of','json',mp4]));
    validateCapture(probe,Math.max(30,captureSeconds-15));
    command('ffmpeg',['-v','error','-xerror','-i',mp4,'-f','null','-']);
    result.captureSha256 = fileHash(mp4); result.originalCaptureSha256 = fileHash(webm);
    result.durationSeconds = Number(probe.format.duration);
    result.status = 'recorded';
    writeFileSync(path.join(output,'review.md'),'# Pending visual review\n\nAutomated remote and decoding checks passed. Watch the whole recording at normal speed and inspect loop boundaries before approval.\n');
    console.log(output);
  } catch (error) {
    result.error = String(error); throw error;
  } finally {
    if (recorder) try {device('emu','screenrecord','stop')} catch {}

    if (startedAvd) {
      try {
        device('emu', 'kill');
        // The emulator acknowledges kill before its transport disappears.
        await waitForDisconnect(() => server('devices'));
      } catch (error) {
        result.cleanupError = String(error);
        result.status = 'failed';
        process.exitCode = 1;
      }
    }
    writeFileSync(resultFile,JSON.stringify(result,null,2));
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href)
  run(process.argv.slice(2)).catch(error=>{ console.error(error.message); process.exitCode=1; });



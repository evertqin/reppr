import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
// @ts-expect-error Native ESM CLI helpers intentionally have no TS declaration file.
import { checkedTarget, validateMedia, validateCapture, waitForDisconnect } from '../scripts/tv-preview.mjs';

const validDevices = 'List of devices attached\nemulator-5580\tdevice product:sdk_tv_x86';
const validName = 'REPPR_Preview\nOK';
const blob = Buffer.from('fixture');
const hash = createHash('sha256').update(blob).digest('hex');
const row = {
  exerciseId: 'dumbbell-curl', equipment: 'dumbbells', variant: 'each', side: 'both',
  width: 720, height: 720, durationMs: 3000, frames: 90,
  video: {bytes: blob.length, sha256: hash, path: 'videos/' + hash + '.mp4'},
  poster: {bytes: blob.length, sha256: hash, path: 'thumbnails/' + hash + '.png'},
};
const manifest = {schemaVersion: 1, version: 'test', entries: [row]};

describe('isolated Android TV preview guard', () => {
  it('accepts only the dedicated live emulator', () => {
    expect(checkedTarget(validDevices,validName)).toBe('emulator-5580');
    expect(() => checkedTarget(validDevices,'Other\nOK')).toThrow();
    expect(() => checkedTarget(validDevices,validName,'192.168.0.20:5555')).toThrow();
    expect(() => checkedTarget(validDevices+'\n192.168.0.20:5555\tdevice',validName)).toThrow();
    expect(() => checkedTarget(validDevices.replace('device product','offline product'),validName)).toThrow();
    expect(() => checkedTarget('List of devices attached',validName)).toThrow();
  });
  it('accepts genuinely empty manifest', () => {
    expect(validateMedia({...manifest,entries: []},()=>{throw new Error('Unexpected media access')})).toEqual([]);
  });
  it('verifies all files and rejects a malformed or changed pack', () => {
    expect(validateMedia(manifest,()=>blob)).toEqual([row.video,row.poster]);
    expect(() => validateMedia(manifest,()=>{throw new Error('missing')})).toThrow('missing');
    expect(() => validateMedia(manifest,()=>Buffer.from('changed'))).toThrow('Changed');
    expect(() => validateMedia({...manifest,entries:[row,row]},()=>blob)).toThrow('duplicate');
    expect(() => validateMedia({...manifest,entries:[{...row,video:{...row.video,path:'../bad.mp4'}}]},()=>blob)).toThrow('Invalid media');
  });
  it('rejects incomplete or missing recording', () => {
    const streams = [{codec_type:'video', codec_name:'h264', pix_fmt:'yuv420p', width:1920,height:1080}];
    expect(()=>validateCapture({streams,format:{duration:'75'}})).not.toThrow();
    expect(()=>validateCapture({streams,format:{duration:'2'}})).toThrow();
    expect(()=>validateCapture({streams:[],format:{duration:'75'}})).toThrow();
    expect(()=>validateCapture({streams:[{...streams[0], width:1080}],format:{duration:'75'}})).toThrow();
  });
});

it('waits for the disposable emulator to leave ADB before the next run', async () => {
  let remaining = 2;
  const pause = async () => { remaining--; };
  await waitForDisconnect(() => remaining ? validDevices : '', pause);
  expect(remaining).toBe(0);
  await expect(waitForDisconnect(() => validDevices, pause)).rejects.toThrow('disconnect');
});

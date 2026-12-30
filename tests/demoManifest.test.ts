import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseManifest, resolveDemo, demoKey } from '../src/animation/resolveDemo';
import { EXERCISE_BY_ID } from '../src/data/exercises';
const fresh=()=>JSON.parse(readFileSync('tests/fixtures/demo-pilot-manifest.json','utf8'));
describe('published demo contract',()=>{
 it('resolves the three pilot IDs with their exact variant; no fallback aliases',()=>{
    const m=parseManifest(fresh());
    for(const e of m.entries) expect(resolveDemo(m,EXERCISE_BY_ID.get(e.exerciseId),undefined,e.variant)).toBe(e);
    const e=m.entries[0];expect(resolveDemo(m,EXERCISE_BY_ID.get(e.exerciseId),'left')).toBeUndefined();
    expect(resolveDemo(m,EXERCISE_BY_ID.get('single-arm-hammer-curl'))).toBeUndefined();
    expect(new Set(m.entries.map(demoKey)).size).toBe(m.entries.length);
 });
 it.each(['duplicate','path','oversized','tempo','side','unknown','equipment','variant'])('rejects %s',kind=>{
    const m=fresh(), e=m.entries[0];
    if(kind==='duplicate')m.entries.push(e);
    if(kind==='path')e.video.path='../untrusted.mp4';
    if(kind==='oversized')e.video.bytes=2*1024*1024;
    if(kind==='tempo')e.frames++;
    if(kind==='side')e.side='left';
    if(kind==='unknown')e.exerciseId='not-a-movement';
    if(kind==='equipment')e.equipment='barbell';
    if(kind==='variant')e.variant='single';
    expect(()=>parseManifest(m)).toThrow();
 });
 it('allows an empty coverage pack',()=>{const m=fresh();m.entries=[];expect(parseManifest(m).entries).toEqual([])});
});

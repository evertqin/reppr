import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { DemoVideo } from '../src/animation/DemoVideo';
import { readFileSync } from 'node:fs';
const entry=JSON.parse(readFileSync('tests/fixtures/demo-pilot-manifest.json','utf8')).entries[0];
const props={entry,label:'Raise', fallback:<span>Raise instructions</span>};
const mq=()=>({matches:false,addEventListener:vi.fn(),removeEventListener:vi.fn()});
beforeEach(()=>{
 vi.stubGlobal('matchMedia',vi.fn(mq));
 vi.spyOn(HTMLMediaElement.prototype,'play').mockResolvedValue(undefined);
 vi.spyOn(HTMLMediaElement.prototype,'pause').mockImplementation(()=>{});
 vi.spyOn(HTMLMediaElement.prototype,'load').mockImplementation(()=>{});
});
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals()});
it('does not allocate a decoder when reduced motion is enabled',()=>{
 vi.stubGlobal('matchMedia',()=>({...mq(),matches:true}));
 const {container}=render(<DemoVideo {...props}/>);
 expect(container.querySelector('video')).toBeNull();expect(screen.getByText('Raise instructions')).toBeTruthy();
});
it('retains cues when a clip and poster both fail',async()=>{
 const {container}=render(<DemoVideo {...props}/>);
 fireEvent.error(container.querySelector('video')!);fireEvent.error(container.querySelector('img')!);
 expect(container.querySelector('video')).toBeNull();expect(screen.getByText('Raise instructions')).toBeTruthy();
});
it('releases a decoder on pause or unmount; does not create another during rerenders',()=>{
 const {container,rerender,unmount}=render(<DemoVideo {...props}/>);
 const original=container.querySelector('video'); expect(original?.loop).toBe(true);
 rerender(<DemoVideo {...props} paused/>);expect(container.querySelector('video')).toBe(original);
 expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();unmount();expect(original?.hasAttribute('src')).toBe(false);
});
it('recovers from refused autoplay on a new online event',async()=>{
 vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValueOnce(new Error('not allowed'));
 const {container}=render(<DemoVideo {...props}/>);
 await waitFor(()=>expect(container.querySelector('video')).toBeNull());
 fireEvent(window,new Event('online'));await waitFor(()=>expect(container.querySelector('video')).not.toBeNull());
});

it('retries an initially unavailable manifest online, then pins the successful version',async()=>{
 const {useSessionDemos}=await import('../src/animation/DemoVideo');
 const {renderHook,act}=await import('@testing-library/react');
 const version={schemaVersion:1,version:'fixture',entries:[]};
 const fetcher=vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ok:true,json:async()=>version});
 vi.stubGlobal('fetch',fetcher);
 const {result}=renderHook(()=>useSessionDemos('workout-A'));
 await waitFor(()=>expect(fetcher).toHaveBeenCalledTimes(1));
 await act(async()=>{window.dispatchEvent(new Event('online'))});
 await waitFor(()=>expect(result.current).toEqual(version));
 await act(async()=>{window.dispatchEvent(new Event('online'))});
 expect(fetcher).toHaveBeenCalledTimes(2);
});

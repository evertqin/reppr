import { useEffect, useRef, useState, type ReactNode } from 'react';
import { demoUrl, parseManifest, type DemoEntry, type DemoManifest } from './resolveDemo';
import { prefersReducedMotion } from './reducedMotion';

// Read once per player visit. Timer ticks must never refresh or replace the current pack.
export function useSessionDemos(planId?:string) {
  const [pack,setPack]=useState<{planId:string;manifest:DemoManifest}>();
  useEffect(()=>{
    if(!planId) return;
    let closed=false, pinned=false;
    let pending:AbortController|undefined;
    async function load() {
      if(closed || pinned || pending) return;
      const controller=new AbortController();
      pending=controller;
      const timeout=window.setTimeout(()=>controller.abort(),5000);
      try {
        const response=await fetch(demoUrl('manifest.json'),{signal:controller.signal,cache:'no-cache'});
        if(!response.ok) return;
        const manifest=parseManifest(await response.json());
        if(!closed && !controller.signal.aborted) {
          pinned=true;
          setPack({planId:planId!,manifest});
        }
      } catch { /* Offline workouts always retain instructions. */ }
      finally { window.clearTimeout(timeout); pending=undefined; }
    }
    void load();
    window.addEventListener('online',load);
    return ()=>{closed=true;pending?.abort();window.removeEventListener('online',load)};
  },[planId]);
  return pack?.planId===planId ? pack?.manifest : undefined;
}

interface Props { progress?:number; entry:DemoEntry; paused?:boolean; label:string; fallback:ReactNode }

export function DemoVideo({entry, progress, paused, label, fallback}:Props){
  const video=useRef<HTMLVideoElement>(null);
  const [reduced,setReduced]=useState(prefersReducedMotion);
  const [failed,setFailed]=useState(false);
  const [posterReady,setPosterReady]=useState(false);
  const [playing,setPlaying]=useState(false);
  const active=!reduced&&!failed;
  useEffect(()=>{
    const media=window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const change=()=>setReduced(prefersReducedMotion());
    const retry=()=>setFailed(false);
    media?.addEventListener?.('change',change);
    window.addEventListener('online',retry);
    return ()=>{
      media?.removeEventListener?.('change',change);
      window.removeEventListener('online',retry);
    };
  },[]);

  useEffect(()=>{
    const el=video.current;
    if(!el || !active) return;
    el.src=demoUrl(entry.video.path);
    return ()=>{
      el.pause();
      el.removeAttribute('src');
      el.load();
    };
  },[entry,active]);

  useEffect(()=>{
    const el=video.current;
    if(!el || !active) return;
    let attempt=0;
    const sync=()=>{
      const id=++attempt;
      if(paused||document.hidden){el.pause();return}
      void el.play().catch(()=>{if(id===attempt)setFailed(true)});
    };
    sync();
    document.addEventListener('visibilitychange',sync);
    return ()=>{attempt++;document.removeEventListener('visibilitychange',sync)};
  },[active,paused,entry]);

  useEffect(()=>{
    const el=video.current;
    if (!el || !playing || progress == null || !Number.isFinite(el.duration)) return;
    const expected = progress * el.duration;
    if (Math.abs(expected-el.currentTime) > 0.25) el.currentTime=expected;
  },[progress,playing]);

  return <div className="demo-media">
    {(!active||!playing) && <>
      {!posterReady && fallback}
      <img src={demoUrl(entry.poster.path)} alt={label} hidden={!posterReady}
        onLoad={()=>setPosterReady(true)} onError={()=>setPosterReady(false)} />
    </>}
    {active && <video ref={video} aria-label={label} hidden={!playing}
      muted playsInline loop disablePictureInPicture tabIndex={-1}
      onPlaying={()=>setPlaying(true)} onError={()=>{setPlaying(false);setFailed(true)}} />}
  </div>;
}

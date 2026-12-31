import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { demoKey, parseManifest, type DemoEntry, type DemoFile } from '../../src/animation/resolveDemo';

interface Approval { exerciseId:string;video:string;poster:string;rights:string;review:string }

function verifyFile(file:DemoFile, root:string) {
  const path=join(root,file.path);
  if(lstatSync(join(root,file.path.split('/')[0])).isSymbolicLink() ||
     !lstatSync(path).isFile() || lstatSync(path).size!==file.bytes) throw Error('Unexpected file or length');
  const data=readFileSync(path);
  if(createHash('sha256').update(data).digest('hex')!==file.sha256) throw Error('Digest mismatch');
  return data;
}

export function stageWeb(root:string,ids:string[]) {
  const source=join(root,'work/demos/pilot');
  const dest=join(root,'public/demos');
  const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
  const manifest=parseManifest(read(join(source,'manifest.json')));
  const current=parseManifest(read(join(dest,'manifest.json')));
  const approvals:Approval[]=read(join(root,'tools/demos/web-approvals.json'));
  const selected:DemoEntry[]=[];
  for(const id of new Set(ids)){
    const entries=manifest.entries.filter(e=>e.exerciseId===id);
    if(!entries.length) throw Error('Unknown exercise: '+id);
    for(const e of entries){
      if(!approvals.some(a=>a.exerciseId===id && a.video===e.video.sha256 &&
        a.poster===e.poster.sha256 && a.rights.trim() && a.review.trim())) throw Error('Missing public rights or review for '+id);
      selected.push(e);
    }
  }
  if(!selected.length) throw Error('Specify reviewed exercise IDs to stage');
  const entries=current.entries.filter(e=>!selected.some(s=>demoKey(s)===demoKey(e))).concat(selected);
  const version=createHash('sha256').update(JSON.stringify(entries)).digest('hex').slice(0,16);
  const next=parseManifest({schemaVersion:1,version,entries});
  const files = entries.flatMap(e=>[e.video,e.poster].map(file=>({
    file, data:verifyFile(file,selected.includes(e)?source:dest)
  })));
  if(lstatSync(dest).isSymbolicLink()) throw Error('Linked demo destination');
  for(const {file,data} of files){
    const dir=join(dest,file.path.split('/')[0]);
    mkdirSync(dir,{recursive:true});
    if(lstatSync(dir).isSymbolicLink()) throw Error('Linked asset folder');
    const path=join(dest,file.path);
    if(existsSync(path)) verifyFile(file,dest);
    else writeFileSync(path,data,{flag:'wx'});
  }
  const tmp=join(dest,'manifest-'+process.pid+'.tmp');
  writeFileSync(tmp,JSON.stringify(next,null,2)+'\n',{flag:'wx'});
  renameSync(tmp,join(dest,'manifest.json'));
  return {version,entries:entries.length,bytes:files.reduce((n,f)=>n+f.file.bytes,0)};
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href)
  console.log(stageWeb(process.cwd(),process.argv.slice(2)));

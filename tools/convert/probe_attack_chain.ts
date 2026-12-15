import { readFileSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { parseAnm } from '../../src/assets/formats/riot/anm';
import { resolveClip, clipKey } from './animgraph';
const R=join(import.meta.dirname,'../../assets_riot/raw');
const tc=(f:string)=>{try{return parseAnm(new Uint8Array(readFileSync(join(R,f)))).hashes.length}catch{return 0}};
for (const id of (process.argv[2]??'xinzhao').split(',')) {
  const meta=JSON.parse(readFileSync(`${R}/_meta/${id}_skin0.json`,'utf8')); const g=meta.graph_raw;
  const walk=(n:string,d=0):any=>{ const k=clipKey(g,n); if(!k) return `?${n}`; const c=g[k]; const t=c.__type;
    if(c.mAnimationResourceData){ const f=c.mAnimationResourceData.mAnimationFilePath.toLowerCase(); let dur=-1; try{dur=parseAnm(new Uint8Array(readFileSync(join(R,f)))).duration}catch{} return `${k}[${basename(f)} ${dur.toFixed(2)}s${c.startFrame?` start${c.startFrame}`:''}${existsSync(join(R,f))?'':' MISSING'}]`; }
    if(t==='SequencerClipData') return `${k}=SEQ(${(c.mClipNameList??[]).map((x:string)=>walk(x,d+1)).join(' + ')})`;
    if(t==='SelectorClipData') return `${k}=SEL(${(c.mSelectorPairDataList??[]).map((p:any)=>p.mProbability+':'+walk(p.mClipName,d+1)).join(' | ')})`;
    if(t==='ConditionBoolClipData') return `${k}=COND(${[c.mFalseConditionClipName,c.mTrueConditionClipName].map((x:string)=>walk(x,d+1)).join(' / ')})`;
    return `${k}=${t}`; };
  console.log(id, walk('Attack1'));
}

'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Check, FileSearch, LoaderCircle } from 'lucide-react';
import type {AtsCheckResult} from '@/lib/ats-checker';
import styles from './scan.module.css';

type Review = {stats:AtsCheckResult['stats'];text:string;duration:number};

export function ScanProgress({filename,review}:{filename?:string;review:Review|null}) {
  const panel=useRef<HTMLDivElement>(null);
  const [step,setStep]=useState(0);
  useEffect(()=>{
    panel.current?.scrollIntoView({block:'center',behavior:'instant'});
  },[]);
  useEffect(()=>{
    if(!review)return;
    const timers=[1,2,3].map(i=>setTimeout(()=>setStep(i),review.duration*i/4));
    return ()=>timers.forEach(clearTimeout);
  },[review]);
  const rows=review ? [
    ['Reading order',review.stats.wordCount.toLocaleString()+' words read'],
    ['Resume structure',review.stats.sectionCount+' section headings found'],
    ['Experience',review.stats.bulletCount+' bullet points found'],
    ['Report','Opening your score and findings'],
  ] : [];
  return <div ref={panel} aria-label="Resume scan progress" role="region" className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-lg">
    <div className="grid sm:grid-cols-[42%_1fr]">
      <div className="relative overflow-hidden bg-[#102824] px-6 pt-6 sm:p-9">
        <div aria-hidden className="relative mx-auto h-40 max-w-64 overflow-hidden rounded-t-lg bg-white px-5 py-5 shadow-xl sm:h-80 sm:rounded-lg">
          {review ? <div className="whitespace-pre-wrap break-words text-[8px] leading-relaxed text-slate-600">
            {review.text.slice(0,1800)}
          </div>:<FileSearch size={42} className="mx-auto mt-9 text-slate-400"/>}
          <span className={styles.beam}/>
        </div>
      </div>
      <div className="flex min-w-0 flex-col justify-center p-6 sm:p-9">
        <p className="mb-1 truncate text-xs font-semibold text-[#22705b]">{filename||'Pasted resume'}</p>
        <h2 className="text-2xl font-bold tracking-tight text-slate-950">{review?'What the scanner found':'Reading your resume'}</h2>
        {review && <p className="mt-1 text-xs text-slate-500">Reviewing the extracted text and scan findings.</p>}
        <div role="status" className="sr-only">{review?rows[step].join('. '):'Waiting for your scan results'}</div>
        {review ? <>
          <ol className="my-5 space-y-4">
            {rows.map(([label,detail],i)=><li key={label} className={`${styles.row} flex items-center gap-3`} style={{'--row-delay':`${i*70}ms`} as CSSProperties}>
              <span className={'grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold '+(step>=i?'bg-[#cdffbf] text-[#103928]':'bg-slate-100 text-slate-500')}>
                {step>i?<Check size={16}/>:step===i?<LoaderCircle className="motion-safe:animate-spin" size={16}/>:i+1}
              </span>
              <div><p className="text-sm font-semibold text-slate-800">{label}</p>
                <p className="text-xs text-slate-500">{step>=i?detail:'\u00a0'}</p>
              </div>
            </li>)}
          </ol>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Review progress" aria-valuenow={(step+1)*25} aria-valuemin={0} aria-valuemax={100}><div className={styles.progress} style={{width:((step+1)*25)+'%'}}/></div>
        </> : <p className="mt-5 flex items-center gap-2 text-sm text-slate-600"><LoaderCircle size={18} className="motion-safe:animate-spin"/>Waiting for the scan results…</p>}
      </div>
    </div>
  </div>;
}

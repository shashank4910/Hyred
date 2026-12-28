'use client';
import {useState,useEffect} from 'react';
import {ArrowRight, FileText, Sparkles, Upload, Check, History} from 'lucide-react';
import {JobComparison} from '@/app/_components/JobComparison';
import {continueMatch} from '@/app/_components/MatchLink';
import type {Application,Edit,Saved} from '@/lib/application';

const card='min-w-0 rounded-xl border border-outline-variant bg-white p-5 sm:p-7';
const field='mt-2 block w-full rounded-lg border border-outline-variant bg-white p-3 text-base font-normal leading-relaxed text-on-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/15';
const button='inline-flex items-center justify-center gap-2 rounded-lg border border-outline-variant bg-white px-4 py-2.5 text-sm font-semibold text-primary hover:bg-surface-container-low disabled:opacity-50';
const primary='inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 font-semibold text-white hover:bg-[#175054] disabled:opacity-50';
const empty:Application={resume:'',job:'',source:'',title:'',letter:''};

async function read(response:Response) {
  const data=await response.json();
  if (!response.ok) throw new Error(data.error || 'Could not complete this step. Please retry.');
  return data;
}

export function ApplicationStudio({initial,signedIn}:{initial:string;signedIn:boolean}) {
  const [app,setApp]=useState({...empty,resume:initial});
  const [versions,setVersions]=useState<Saved[]>([]);
  const [remaining,setRemaining]=useState<number|null|undefined>();
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [dirty,setDirty]=useState(false);
  const [edits,setEdits]=useState<Edit[]>([]);
  const [comparing,compare]=useState(false);
  const {resume,source,job,title,letter}=app;
  const ready=resume.trim().length>=50 && job.trim().length>=50;
  useEffect(()=>{
    const token=new URLSearchParams(location.search).get('draft');
    if (token && /^[a-f0-9-]{36}$/.test(token)) {
      try {
        const key='match-'+token;
        const draft=JSON.parse(sessionStorage.getItem(key)||'null');
        sessionStorage.removeItem(key);
        history.replaceState(null,'',location.pathname);
        if (draft?.until>Date.now()) {
          setApp({...empty,source:draft.resume,resume:draft.resume,job:draft.job,title:draft.title});
          compare(draft.job.trim().length>=50 && draft.resume.trim().length>=50);
          setDirty(true);
        } else setError('The draft expired. Paste the resume and job again.');
      } catch {setError('Unable to open your temporary draft.');}
    }
    if (signedIn) fetch('/api/applications',{cache:'no-store'}).then(read).then(data=>{
      setVersions(data.versions);setRemaining(data.usage.remaining);
    }).catch(()=>setError('Version history could not load. Refresh to retry.'));
  },[signedIn]);

  useEffect(()=>{
    if (!dirty) return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty]);

  function patch(next:Partial<Application>) {
    setApp(prev=>({...prev,...next}));setDirty(true);setMessage('');setError('');
  }
  async function perform(label:string,fn:()=>Promise<void>) {
    setBusy(label);setMessage('');setError('');
    try {await fn();} catch(e) {setError(e instanceof Error?e.message:'Please retry.');}
    finally {setBusy('');}
  }
  function send(action:'tailor'|'save'|'letter') {
    if (action==='letter' && letter && !confirm('Replace your current cover letter?')) return;
    void perform({save:'Saving version',letter:'Writing your letter',tailor:'Reviewing experience'}[action],async()=>{
      const data=await read(await fetch('/api/applications',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...app,source:source||resume,action})}));
      if(action==='save') {
        setVersions(v=>[data.version,...v].slice(0,50));setDirty(false);setMessage('Version saved. The original resume is unchanged.');
      } else if(action==='letter') {
        patch({letter:data.letter});setMessage('Draft ready. Review the facts and signature before sending.');
      } else {
        setRemaining(data.usage.remaining);setEdits(data.edits);
      }
    });
  }
  function decide(edit:Edit,accept:boolean) {
    if (accept) patch({resume:resume.split('\n').map(line=>line.trim()===edit.original?line.replace(edit.original,()=>edit.replacement):line).join('\n')});
    setEdits(edits.filter(item=>item!==edit));
  }
  function exportButtons(text:string,kind:string) {
    return <div className="mt-3 flex flex-wrap gap-2">{(['pdf','docx'] as const).map(format=>
      <button className={button} key={format} disabled={!text.trim()} onClick={()=>void perform('Preparing download',async()=>{
        const {downloadDocument}=await import('@/lib/application-export');
        await downloadDocument(text,(title||'Application')+' '+kind,format);
      })}><FileText size={15}/>{kind} {format.toUpperCase()}</button>)}</div>;
  }
  function mayLeave(){return !dirty || confirm('Discard unsaved changes?');}

  const Content = signedIn ? 'div' : 'main';
  return <div className={signedIn ? 'text-on-surface' : 'min-h-screen bg-background text-on-surface'}>
    {!signedIn && <header className="border-b border-outline-variant bg-white"><div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-4">
      <a href="/" className="inline-flex items-center gap-2 text-2xl font-semibold tracking-tight text-primary"><span className="grid h-9 w-9 place-items-center rounded-lg bg-primary text-lg text-white">H</span>Hyred</a>
      <a className={button} href={signedIn?'/ats-checker':'/free-tools/ats-score-checker'}>ATS checker</a>
    </div></header>}
    <Content className={signedIn ? 'mx-auto max-w-6xl' : 'mx-auto max-w-6xl px-4 pb-24 pt-9 sm:pt-14'}>
      <h1 className="max-w-3xl text-3xl font-medium tracking-[-0.05em] text-primary sm:text-5xl">Match your resume to a job description</h1>
      <p className="mb-6 mt-4 max-w-2xl text-zinc-600">Compare what the role asks for with what your resume shows. Review each change before you use it.</p>
      <fieldset disabled={!!busy} className="min-w-0 space-y-5">
      {signedIn && versions.length>0 && <label className="flex flex-wrap items-center gap-2 text-sm font-semibold"><History size={17}/> Saved versions
        <select aria-label="Saved versions" value="" className="max-w-full rounded-xl border bg-white p-3" onChange={e=>{
          const id=e.target.value;if(!id || !mayLeave())return;
          void perform('Opening version',async()=>{
            const saved=await read(await fetch('/api/applications?id='+encodeURIComponent(id),{cache:'no-store'}));
            setApp(saved);compare(true);setDirty(false);setEdits([]);setMessage('Opened a saved copy. Saving creates a new version.');
          });
        }}><option value="">Open a version</option>{versions.map(v=><option key={v.id} value={v.id}>{v.label || 'Resume'} · {new Date(v.created_at).toLocaleString()}</option>)}</select>
      </label>}
      {!comparing ? <section className={card}>
        <div className="grid gap-5 md:grid-cols-2">
          <div><label className="font-bold">Your resume<textarea className={field} rows={11} placeholder="Paste your resume here" value={resume} maxLength={30000} onChange={e=>patch({resume:e.target.value})}/></label>
          <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-sm font-semibold underline"><Upload size={16}/> Use a PDF, DOCX or text file
            <input className="sr-only" type="file" accept=".pdf,.doc,.docx,.txt" onChange={e=>{
              const file=e.target.files?.[0];e.target.value='';if(!file)return;
              void perform('Reading resume',async()=>{
                const form=new FormData();form.append('resume',file);form.append('engine','structural');
                const data=await read(await fetch('/api/ats-checker?purpose=import',{method:'POST',body:form}));
                if(data.resume_text.length>30000)throw new Error('Please paste up to 30,000 characters.');
                patch({resume:data.resume_text});
              });
            }}/></label></div>
          <label className="font-bold">Job description<textarea className={field} rows={11} value={job} placeholder="Paste the responsibilities and qualifications" maxLength={20000} onChange={e=>patch({job:e.target.value})}/></label>
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-4"><button className={primary} disabled={!ready} onClick={()=>{setApp({...app,source:resume,letter:''});setEdits([]);compare(true);setMessage('');setError('');}}>Compare with job <ArrowRight size={17}/></button>
        <p className="text-sm text-zinc-600">At least 50 characters in each field. Comparison runs in your browser.</p></div>
      </section> : <>
        <div className="flex flex-wrap gap-2">
          <button className={button} onClick={()=>{if(mayLeave()){setApp({...empty,resume:source||resume,job,title});setEdits([]);setDirty(false);compare(false);setMessage('');setError('');}}}>Edit inputs</button>
          <button className={button} onClick={()=>{if(mayLeave()){setApp({...empty,resume:initial});compare(false);setEdits([]);setDirty(false);setMessage('');setError('');}}}>New application</button>
        </div>
        <JobComparison resume={resume} job={job}/>
        {!signedIn ? <section className={card}><h2 className="text-xl font-bold">Prepare a tailored application</h2>
          <p className="my-3 text-zinc-600">Sign in to review AI edits, create a cover letter and save versions. Your text will stay in this tab for up to 15 minutes during sign-in.</p>
          <button className={primary} onClick={()=>{setDirty(false);setTimeout(()=>continueMatch(resume,job,true,title),0);}}>Sign in to tailor <ArrowRight size={16}/></button>
          {exportButtons(resume,'Resume')}</section> :
        <section className={card}>
          <h2 className="text-2xl font-bold tracking-tight">Fix Studio</h2>
          <p className="mb-5 mt-1 text-sm text-zinc-600">AI uses your current text and this job. Only accept accurate suggestions. Your profile stays unchanged.</p>
          <label className="block max-w-xl font-semibold">Job title and company<input className={field} maxLength={160} value={title} placeholder="Data analyst at Acme" onChange={e=>patch({title:e.target.value})}/></label>
          <div className="my-4 flex flex-wrap items-center gap-3">
            <button className={primary} disabled={!ready||!!edits.length||remaining===0} onClick={()=>send('tailor')}><Sparkles size={17}/>Tailor with AI</button>
            <span className="text-sm">1 Studio credit for suggestions {typeof remaining==='number'?'· '+remaining+' left':''}</span>
          </div>
          {edits.map(edit=><article key={edit.original} className="my-3 space-y-2 rounded-xl border bg-zinc-50 p-4">
            <p className="text-sm text-zinc-500">{edit.original}</p><p className="font-semibold">{edit.replacement}</p><p className="text-sm text-zinc-700">{edit.reason}</p>
            <div className="flex gap-2"><button className={primary} onClick={()=>decide(edit,true)}><Check size={16}/>Accept</button><button className={button} onClick={()=>decide(edit,false)}>Reject</button></div>
          </article>)}
          <details className="mb-4 text-sm"><summary className="cursor-pointer font-semibold">View original resume</summary><pre className="mt-3 whitespace-pre-wrap break-words font-sans">{source||resume}</pre></details>
          <div className="grid gap-6 lg:grid-cols-2">
            <div><label className="font-bold">Resume draft<textarea value={resume} readOnly={!!edits.length} className={field} rows={16} maxLength={30000} onChange={e=>patch({resume:e.target.value})}/></label>
            {edits.length>0 && <p className="text-sm">Review all suggestions to unlock manual edits.</p>}
            {exportButtons(resume,'Resume')}</div>
            <div><label className="font-bold">Cover letter<textarea className={field} rows={16} maxLength={10000} value={letter} onChange={e=>patch({letter:e.target.value})} placeholder="Generate a draft from the edited resume or write your own."/></label>
            <button className={button+' mt-3'} disabled={!ready||!!edits.length} onClick={()=>send('letter')}>{letter?'Rewrite cover letter':'Draft cover letter'}</button>
            {letter&&exportButtons(letter,'Letter')}</div>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-3 border-t pt-5">
            <button className={primary} disabled={!ready||!!edits.length} onClick={()=>send('save')}>Save version</button>
            <span className="text-sm text-zinc-600">Save, reopen and download without extra credits.</span>
          </div>
        </section>}
      </>}
      </fieldset>
      {(busy || message || error) && <div role={error?'alert':'status'} className={'sticky bottom-4 mt-3 rounded-2xl p-4 font-medium text-white shadow-xl '+(error?'bg-red-800':'bg-zinc-900')}>{busy?busy+'…':error||message}</div>}
    </Content>
  </div>;
}

'use client';

export function continueMatch(resume:string,job:string,signIn=false,title='') {
  const path='/resume-job-description-match';
  try {
    const token=crypto.randomUUID();
    sessionStorage.setItem('match-'+token,JSON.stringify({resume,job,title,until:Date.now()+900000}));
    const next=path+'?draft='+token;
    location.assign(signIn?'/login?next='+encodeURIComponent(next):next);
  } catch {
    if (confirm('Browser storage unavailable. Continue without transferring your text?'))
      location.assign(signIn?'/login?next='+path:path);
  }
}

export function MatchLink({resume,job}:{resume:string;job:string}) {
  return <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-zinc-950 p-4 text-white">
    <span className="font-medium">See how this resume fits a specific role.</span>
    <button type="button" className="rounded-full bg-lime-300 px-5 py-2 font-bold text-zinc-950" onClick={()=>continueMatch(resume,job)}>Match to a job →</button>
  </div>;
}

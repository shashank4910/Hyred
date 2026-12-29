'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Minus, Plus, X } from 'lucide-react';
import motion from './report-motion.module.css';

import { locate, type Passage } from '@/lib/resume-locations';
import { findMarks, type PageCache, type PdfMark } from './pdf-marks';

export type SourceFile = {url: string; kind: 'pdf' | 'docx' | 'image'};

export function sourceFromUpload(file: File): SourceFile | null {
  if (/\.pdf$/i.test(file.name)) return {kind: 'pdf', url: URL.createObjectURL(file)};
  if (/\.docx$/i.test(file.name)) return {kind: 'docx', url: URL.createObjectURL(file)};
  return null;
}

const tools = 'inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40';
const assets = '/static/ats-viewer/';

async function bytes(url: string) {
  if (!url.startsWith('blob:') && !url.startsWith('data:')) throw new Error('Invalid source');
  const response = await fetch(url);
  if (!response.ok) throw new Error('Missing file');
  return response.arrayBuffer();
}

type Annotation = {selection?: Passage | null; clear?: () => void};

function MarkerBar({selection, clear, count, index, move}: Annotation & {
  count: number | null; index:number; move:(n:number)=>void;
}) {
  if (!selection) return null;
  return <div className={'flex items-center gap-2 border-t px-3 py-2 text-xs '+(selection.positive?'bg-teal-50 text-teal-900':'bg-red-50 text-red-900')}>
    <div role="status" className="min-w-0 flex-1">
      <strong>{selection.label}</strong>
      {count === null ? ' · Finding passage…' : !count ? ' · Couldn’t locate these words on the page.' :
        count > 1 ? ' · Match '+(index+1)+' of '+count : ''}
    </div>
    {!!count && count>1 && <>
      <button type="button" aria-label="Previous match" className={tools} onClick={()=>move((index+count-1)%count)}><ChevronLeft size={15}/></button>
      <button type="button" aria-label="Next match" className={tools} onClick={()=>move((index+1)%count)}><ChevronRight size={15}/></button>
    </>}
    <button type="button" aria-label="Clear highlight" className={tools} onClick={clear}><X size={15}/></button>
  </div>;
}

function reveal(node?:Element | null) {
  node?.scrollIntoView({block:'center', inline:'nearest', behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}

function SourcePages({file, selection, clear}: {file: SourceFile} & Annotation) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [current,setCurrent] = useState(1);
  const [total,setTotal] = useState(0);
  const [zoom,setZoom] = useState(100);
  const [status,setStatus] = useState<'loading'|'ready'|'failed'>('loading');
  const [hasPage,setHasPage] = useState(false);
  const [renderedPage,setRenderedPage] = useState(1);
  const [pdf,setPdf] = useState<import('pdfjs-dist').PDFDocumentProxy | null>(null);

  const cache = useRef<PageCache>(new Map());
  const [marks,setMarks] = useState<PdfMark[] | null>(null);
  const [index,setIndex] = useState(0);
  const [wordRuns,setWordRuns] = useState<string[] | null>(null);
  const wordMatches = useMemo(()=>selection && wordRuns ? locate(wordRuns, selection) : null,[selection,wordRuns]);

  useEffect(()=>{
    let cancelled=false;
    setIndex(0);
    setMarks(null);
    if (selection && pdf) {
      findMarks(pdf,cache.current,selection,()=>cancelled).then(found=>{
        if(cancelled) return;
        setMarks(found);
        if(found.length) setCurrent(found[0].page);
      }).catch(()=>{if(!cancelled)setMarks([]);});
    }
    return ()=>{cancelled=true;};
  },[selection,pdf]);

  useEffect(() => {
    if (file.kind !== 'pdf') return;
    let disposed = false;
    let task: import('pdfjs-dist').PDFDocumentLoadingTask | undefined;
    (async () => {
      const moduleUrl = assets + 'pdf.mjs';
      const lib: typeof import('pdfjs-dist') = await import(/* webpackIgnore: true */ moduleUrl);
      const data = await bytes(file.url);
      if (disposed) return;
      lib.GlobalWorkerOptions.workerSrc = assets + 'pdf.worker.mjs';
      const base = location.origin + assets;
      task = lib.getDocument({data, cMapUrl:base+'cmaps/', cMapPacked:true,
        standardFontDataUrl:base+'standard_fonts/', wasmUrl:base+'wasm/'});
      const doc = await task.promise;
      if (!disposed) {setPdf(doc); setTotal(doc.numPages);}
    })().catch(()=>{if(!disposed) setStatus('failed');});
    return () => {disposed=true; void task?.destroy();};
  },[file.kind,file.url]);

  useEffect(() => {
    if (!pdf || !canvas.current) return;
    let disposed=false;
    let render: import('pdfjs-dist').RenderTask | undefined;
    const pageCanvas=canvas.current;
    setStatus('loading');
    (async () => {
      const page=await pdf.getPage(current);
      if (disposed) return;
      const size=page.getViewport({scale:1});
      const scale=Math.min(2000/size.width,3000/size.height);
      const viewport=page.getViewport({scale});
      // Render offscreen so changing pages does not collapse the preview or
      // leave a partially painted page visible while PDF.js is working.
      const buffer=document.createElement('canvas');
      buffer.width=Math.ceil(viewport.width);
      buffer.height=Math.ceil(viewport.height);
      render=page.render({canvas:buffer,viewport});
      await render.promise;
      if(!disposed) {
        pageCanvas.width=buffer.width;
        pageCanvas.height=buffer.height;
        pageCanvas.getContext('2d')?.drawImage(buffer,0,0);
        setRenderedPage(current);
        setHasPage(true);
        setStatus('ready');
      }
    })().catch(()=>{if(!disposed)setStatus('failed');});
    return ()=>{disposed=true;render?.cancel();};
  },[pdf,current]);

  useEffect(()=>{ if(scroller.current) scroller.current.scrollTop=0; },[current]);

  useEffect(()=>{
    if(file.kind!=='docx') return;
    const receive=(event:MessageEvent)=>{
      if (!frame.current || event.source!==frame.current.contentWindow) return;
      if(Array.isArray(event.data?.runs)) {
        setWordRuns(event.data.runs);
        setStatus('ready');
      }
      if(event.data==='word-failed') setStatus('failed');
    };
    window.addEventListener('message',receive);
    const timeout=setTimeout(()=>setStatus(s=>s==='loading'?'failed':s),30000);
    return ()=>{window.removeEventListener('message',receive);clearTimeout(timeout);};
  },[file.kind]);
  useEffect(()=>{
    if(status==='ready') frame.current?.contentWindow?.postMessage({scale:zoom/100},'*');
  },[status,zoom]);

  useEffect(()=>{
    if (wordRuns) frame.current?.contentWindow?.postMessage({parts:wordMatches?.[index] ?? [], positive:selection?.positive},'*');
  },[wordRuns,wordMatches,index,selection]);

  const mark = selection && marks?.[index];
  useEffect(()=>{
    if (!mark || mark.page!==renderedPage || status!=='ready') return;
    const id=requestAnimationFrame(()=>reveal(scroller.current?.querySelector('[data-highlight]')));
    return ()=>cancelAnimationFrame(id);
  },[mark,renderedPage,status,zoom]);

  if(file.kind==='image') return <img src={file.url} alt="Uploaded resume" className="w-full"/>;
  if(status==='failed') return <div className="p-4">
    <p role="alert" className="mb-3 text-sm text-amber-800">We couldn’t open the original document. Try uploading a searchable PDF.</p>

  </div>;
  return <div className="min-w-0">
    <div className="flex flex-wrap items-center justify-between gap-2 border-y border-slate-200 bg-slate-50 px-3 py-2 text-xs">
      {file.kind==='pdf' ? <div className="flex items-center gap-1">
        <button type="button" className={tools} aria-label="Previous page" disabled={current===1} onClick={()=>{clear?.();setCurrent(n=>n-1);}}><ChevronLeft size={16}/></button>
        <span className="px-1 tabular-nums" aria-live="polite">{current} / {total||'…'}</span>
        <button type="button" className={tools} aria-label="Next page" disabled={current>=total} onClick={()=>{clear?.();setCurrent(n=>n+1);}}><ChevronRight size={16}/></button>
      </div>:<span>Word preview</span>}
      <div className="flex items-center gap-1">
        <button type="button" aria-label="Zoom out" className={tools} disabled={zoom<=100} onClick={()=>setZoom(n=>n-25)}><Minus size={15}/></button>
        <button type="button" className={tools+' px-2'} aria-label="Fit to width" onClick={()=>setZoom(100)}>{zoom===100?'Fit':zoom+'%'}</button>
        <button type="button" aria-label="Zoom in" className={tools} disabled={zoom>=250} onClick={()=>setZoom(n=>n+25)}><Plus size={15}/></button>
      </div>
    </div>
    <MarkerBar selection={selection} clear={clear} count={(file.kind==='pdf'?marks:wordMatches)?.length??null}
      index={index} move={n=>{setIndex(n); if(marks?.[n])setCurrent(marks[n].page);}}/>
    {status==='loading'&&<div role="status" className="p-3 text-center text-sm">Opening your document…</div>}
    {file.kind==='pdf' ? <div data-scroll="" ref={scroller} className="max-h-[62vh] overflow-auto bg-slate-100 p-2 sm:p-4">
      <div className="relative overflow-hidden bg-white shadow-md" style={{width:zoom+'%',display:hasPage?'block':'none'}}>
        <canvas ref={canvas} role="img" aria-label={'Uploaded PDF page '+renderedPage} className="block h-auto w-full"/>
        {mark && mark.page===renderedPage && mark.boxes.map((box,i)=>
          <span aria-hidden key={i} data-highlight={selection?.positive?'positive':'issue'} className={motion.highlight}
            style={{top:box.top+'%',left:box.left+'%',width:box.width+'%',height:box.height+'%',transform:'rotate('+box.angle+'rad)'}}/>)}
      </div>
    </div> : <iframe ref={frame} className="block h-[65vh] w-full border-0" title="Word document preview"
      sandbox="allow-scripts" src="/static/ats-word.html" onLoad={async event=>{
        const target=event.currentTarget.contentWindow;
        try {
          const buffer=await bytes(file.url);
          if(target===frame.current?.contentWindow)target?.postMessage({bytes:buffer},'*',[buffer]);
        }catch{setStatus('failed');}
      }}/>}
  </div>;
}

function PlainText({text,selection,clear}:{text:string} & Annotation) {
  const panel=useRef<HTMLPreElement>(null);
  const [index,setIndex]=useState(0);
  const matches=useMemo(()=>selection?locate([text],selection):[],[text,selection]);
  const hit=matches[index]?.[0];
  useEffect(()=>setIndex(0),[selection]);
  useEffect(()=>{if(hit)reveal(panel.current?.querySelector('mark'));},[hit]);
  return <>
    <MarkerBar selection={selection} clear={clear} count={matches.length} index={index} move={setIndex}/>
    <pre ref={panel} className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words bg-white p-4 font-sans text-sm leading-relaxed text-slate-800">
      {hit?<>{text.slice(0,hit.start)}<mark className={motion.inline} data-highlight={selection?.positive?'positive':'issue'}>{text.slice(hit.start,hit.end)}</mark>{text.slice(hit.end)}</>:text}
    </pre>
  </>;
}

export function OriginalDocument({file,text,selection,clear}:{file?:SourceFile|null;text:string} & Annotation) {
  return file ? <SourcePages key={file.url} file={file} selection={selection} clear={clear}/> :
    <PlainText text={text} selection={selection} clear={clear}/>;
}

export function ResumeSource({file,text,filename,selection,clear}:{
  file?:SourceFile|null; text:string; filename?:string|null;
} & Annotation) {
  const missing = !file && filename && /\.(docx?|pdf|png|jpe?g)$/i.test(filename);
  return <section aria-label="Resume preview" className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
      <h3 className="text-base font-bold">Your resume</h3>
      <p className="min-w-0 max-w-full truncate text-xs text-slate-500">{filename||'Pasted resume'}</p>
    </div>
    {file?.kind==='docx' && <p className="px-4 pb-2 text-xs text-slate-600">Word fonts and page breaks may vary. Use a PDF for an exact layout.</p>}
    {missing ? <p role="status" className="px-4 pb-4 text-sm">Original layout unavailable. Upload a PDF or DOCX to see highlights on the page.</p> :
      <div className={motion.document}><OriginalDocument file={file} text={text} selection={selection} clear={clear}/></div>}
  </section>;
}

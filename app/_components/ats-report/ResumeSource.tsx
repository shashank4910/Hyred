'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, FileText, Minus, Plus, ScanText } from 'lucide-react';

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

function SourcePages({file, text}: {file: SourceFile; text: string}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [current,setCurrent] = useState(1);
  const [total,setTotal] = useState(0);
  const [zoom,setZoom] = useState(100);
  const [status,setStatus] = useState<'loading'|'ready'|'failed'>('loading');
  const [pdf,setPdf] = useState<import('pdfjs-dist').PDFDocumentProxy | null>(null);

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
      pageCanvas.width=Math.ceil(viewport.width);
      pageCanvas.height=Math.ceil(viewport.height);
      render=page.render({canvas:pageCanvas,viewport});
      await render.promise;
      if(!disposed) setStatus('ready');
    })().catch(()=>{if(!disposed)setStatus('failed');});
    return ()=>{disposed=true;render?.cancel();};
  },[pdf,current]);

  useEffect(()=>{
    if(file.kind!=='docx') return;
    const receive=(event:MessageEvent)=>{
      if (!frame.current || event.source!==frame.current.contentWindow) return;
      if(event.data==='word-ready') setStatus('ready');
      if(event.data==='word-failed') setStatus('failed');
    };
    window.addEventListener('message',receive);
    const timeout=setTimeout(()=>setStatus(s=>s==='loading'?'failed':s),30000);
    return ()=>{window.removeEventListener('message',receive);clearTimeout(timeout);};
  },[file.kind]);
  useEffect(()=>{
    if(status==='ready') frame.current?.contentWindow?.postMessage({scale:zoom/100},'*');
  },[status,zoom]);

  if(file.kind==='image') return <img src={file.url} alt="Uploaded resume" className="w-full"/>;
  if(status==='failed') return <div className="p-4">
    <p role="alert" className="mb-3 text-sm text-amber-800">Layout preview unavailable. Here’s the text the scan read.</p>
    <PlainText text={text}/>
  </div>;
  return <div className="min-w-0">
    <div className="flex flex-wrap items-center justify-between gap-2 border-y border-slate-200 bg-slate-50 px-3 py-2 text-xs">
      {file.kind==='pdf' ? <div className="flex items-center gap-1">
        <button type="button" className={tools} aria-label="Previous page" disabled={current===1} onClick={()=>setCurrent(n=>n-1)}><ChevronLeft size={16}/></button>
        <span className="px-1 tabular-nums" aria-live="polite">{current} / {total||'…'}</span>
        <button type="button" className={tools} aria-label="Next page" disabled={current>=total} onClick={()=>setCurrent(n=>n+1)}><ChevronRight size={16}/></button>
      </div>:<span>Word preview</span>}
      <div className="flex items-center gap-1">
        <button type="button" aria-label="Zoom out" className={tools} disabled={zoom<=100} onClick={()=>setZoom(n=>n-25)}><Minus size={15}/></button>
        <button type="button" className={tools+' px-2'} aria-label="Fit to width" onClick={()=>setZoom(100)}>{zoom===100?'Fit':zoom+'%'}</button>
        <button type="button" aria-label="Zoom in" className={tools} disabled={zoom>=250} onClick={()=>setZoom(n=>n+25)}><Plus size={15}/></button>
      </div>
    </div>
    {status==='loading'&&<div role="status" className="p-3 text-center text-sm">Opening your document…</div>}
    {file.kind==='pdf' ? <div className="max-h-[74vh] overflow-auto bg-slate-100 p-2 sm:p-4">
      <canvas ref={canvas} role="img" aria-label={'Uploaded PDF page '+current} className="block h-auto max-w-none bg-white shadow-md" style={{width:zoom+'%',display:status==='ready'?'block':'none'}}/>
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

function PlainText({text}:{text:string}) {
  return <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words bg-slate-50 p-4 font-sans text-sm leading-relaxed text-slate-800">{text}</pre>;
}

export function OriginalDocument({file,text}:{file?:SourceFile|null;text:string}) {
  return file ? <SourcePages key={file.url.slice(0,90)} file={file} text={text}/> : <PlainText text={text}/>;
}

function Readout({text,selection,highlights}:{text:string;selection?:{quote:string}|null;highlights:string[]}) {
  const panel=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const parent=panel.current;
    const match=parent?.querySelector<HTMLElement>('[data-active]');
    if(parent && match)parent.scrollTop=Math.max(0,match.offsetTop-parent.clientHeight/3);
  },[selection]);
  const normalize=(s:string)=>s.toLowerCase().replace(/\s+/g,' ').replace(/^…|…$/g,'').trim();
  const selected=normalize(selection?.quote||'');
  const quotes=highlights.map(normalize).filter(Boolean);
  return <div ref={panel} className="relative max-h-[62vh] overflow-auto whitespace-pre-wrap break-words border-t bg-slate-50 p-4 text-sm leading-relaxed text-slate-800">
    {text.split('\n').map((line,i)=>{
      const value=normalize(line);
      const matches=(q:string)=>!!q && (value.includes(q) || (value.length>20 && q.includes(value)));
      const active=matches(selected);
      const highlight=active || quotes.some(matches);
      return <div key={i} data-active={active?'yes':undefined} className="min-h-3">
        {highlight?<mark className={active?'bg-amber-200':'bg-amber-100'}>{line}</mark>:line}
      </div>;
    })}
  </div>;
}

export function ResumeSource({file,text,filename,highlights=[],selection}:{
  file?:SourceFile|null; text:string; filename?:string|null; highlights?:string[]; selection?:{quote:string}|null;
}) {
  const [readout,showReadout]=useState(false);
  const showText=readout||!file;
  useEffect(()=>{if(selection)showReadout(true);},[selection]);
  const switchStyle=(selected:boolean)=>'flex items-center justify-center gap-1.5 rounded-lg px-3 py-2.5 text-xs font-bold transition-colors '+(selected?'bg-[#10201d] text-white':'text-slate-600 hover:bg-white');
  return <section aria-label="Resume preview" className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4">
      <div className="min-w-0">
        <h3 className="text-base font-bold">Your resume</h3>
        <p className="max-w-[18rem] truncate text-xs text-slate-500">{filename||'Pasted text'}</p>
      </div>
      {file && <div className="flex rounded-xl bg-slate-100 p-1">
        <button type="button" aria-pressed={!showText} onClick={()=>showReadout(false)} className={switchStyle(!showText)}><FileText size={15}/>{file.kind==='docx'?'Word preview':'Original PDF'}</button>
        <button type="button" aria-pressed={showText} onClick={()=>showReadout(true)} className={switchStyle(showText)}><ScanText size={15}/>ATS text</button>
      </div>}
    </div>
    <p className="px-4 py-3 text-xs leading-5 text-slate-600">
      {showText ? (!file && filename && /\.docx?\b|\.pdf\b/i.test(filename)
        ? 'Extracted text only. Upload a PDF to see the exact layout.'
        : 'This is the text the scanner read, in reading order. Check for missing or misplaced details.')
        : file?.kind==='docx' ? 'Rendered from your Word file. Fonts and page breaks may differ. Use PDF for an exact layout.'
        : 'Your uploaded PDF, unchanged. Select ATS text to check what the scanner read.'}
    </p>
    {file && <div hidden={showText}><OriginalDocument file={file} text={text}/></div>}
    {showText && <Readout text={text} selection={selection} highlights={highlights}/>}
  </section>;
}

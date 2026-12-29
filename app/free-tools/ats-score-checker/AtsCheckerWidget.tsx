'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import { sourceFromUpload, type SourceFile } from '@/app/_components/ats-report/ResumeSource';
import { ScanProgress } from './ScanProgress';
import {
  Upload,
  FileText,
  XCircle,
  BarChart3,
  Search,
  BookOpen,
  ClipboardPaste,
} from 'lucide-react';
import type { AtsCheckResult } from '@/lib/ats-checker';
import { trackReport } from '@/lib/report-events';
import type { ScanDraft } from '@/lib/ats-signin';
import type { AtsReport } from '@/lib/ats-report';
import { ATS_SAMPLE_JD, ATS_SAMPLE_RESUME } from '@/lib/ats-checker-samples';
import { isResumeFilename, RESUME_FILE_ACCEPT } from '@/lib/resume-upload';
import { AtsPublicReport } from './AtsPublicReport';
import { discardScan, storeScan } from '@/lib/ats-signin';
import { blobUrlToDataUrl } from '@/lib/ats-fix-session';

type InputMode = 'file' | 'paste';

export function AtsCheckerWidget() {
  const [inputMode, setInputMode] = useState<InputMode>('file');
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [jdText, setJdText] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AtsCheckResult | null>(null);
  const [serverReport, setServerReport] = useState<AtsReport | null>(null);
  const [resumeText, setResumeText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const signingIn = useRef(false);
  const carry=useRef<Pick<ScanDraft,'selection'|'comparison'>>({});
  const [preview,setPreview]=useState<{token:string;line:string}>();
  const [original, setOriginal] = useState<SourceFile|null>(null);
  const [review, setReview] = useState<{stats:AtsCheckResult['stats'];text:string;duration:number}|null>(null);
  useEffect(()=>{
    if (!result || inputMode !== 'file' || !resumeFile) { setOriginal(null); return; }
    const source=sourceFromUpload(resumeFile);
    setOriginal(source);
    return ()=>{ if(source)URL.revokeObjectURL(source.url); };
  },[result,inputMode,resumeFile]);

  const canSubmit =
    inputMode === 'file'
      ? resumeFile !== null
      : pasteText.trim().length >= 50;

  const acceptFile = useCallback((file: File) => {
    if (!isResumeFilename(file.name)) {
      setError('Please upload a .pdf, .doc, .docx, or .txt file.');
      return;
    }
    setError(null);
    setResumeFile(file);
  }, []);

  // A file can be selected before React attaches its change handler.
  useEffect(() => {
    const earlyFile = fileRef.current?.files?.[0];
    if (earlyFile) acceptFile(earlyFile);
  }, [acceptFile]);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      const file = e.dataTransfer.files[0];
      if (file) acceptFile(file);
    },
    [acceptFile],
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) acceptFile(file);
  };

  const loadSample = () => {
    setInputMode('paste');
    setPasteText(ATS_SAMPLE_RESUME);
    setJdText(ATS_SAMPLE_JD);
    setResumeFile(null);
    setError(null);
  };

  const runCheck = async (showReview=true) => {
    if (!canSubmit) return;
    const start=performance.now();
    setReview(null);
    setLoading(true);
    setResult(null);
    setServerReport(null);
    setError(null);

    try {
      let res: Response;

      if (inputMode === 'file' && resumeFile) {
        const formData = new FormData();
        formData.append('resume', resumeFile);
        if (jdText.trim()) formData.append('job_description', jdText.trim());
        res = await fetch(showReview ? '/api/ats-checker' : '/api/ats-checker?purpose=import', { method: 'POST', body: formData });
      } else {
        res = await fetch('/api/ats-checker', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            resume_text: pasteText.trim(),
            job_description: jdText.trim() || undefined,
          }),
        });
      }

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Check failed (${res.status})`);
      }
      const data = await res.json();
      const text = typeof data.resume_text === 'string' ? data.resume_text : pasteText.trim();
      if (showReview) {
        const duration=Math.max(4000,10200-(performance.now()-start));
        setReview({stats:data.stats,text,duration});
        await new Promise(resolve=>setTimeout(resolve,duration));
      }
      setResumeText(text);
      setPreview(data.preview);
      setServerReport(data.report ?? null);
      setResult(data);
      return text as string;
    } catch (e) {
      setError((e as Error).message || 'Something went wrong');
    } finally {
      setReview(null);
      setLoading(false);
    }
  };

  const reset = () => {
    carry.current={};
    setPreview(undefined);
    try { discardScan(sessionStorage); } catch { /* Private storage unavailable. */ }
    setResult(null);
    setServerReport(null);
    setResumeText('');
    setResumeFile(null);
    setPasteText('');
    setJdText('');
    setError(null);
  };

  const signIn = async () => {
    if (loading || signingIn.current) return;
    signingIn.current = true;
    try {
      const file = inputMode === 'file' ? resumeFile : null;
      const resume = resumeText || (file ? await runCheck(false) : inputMode === 'paste' ? pasteText : '');
      if (!resume?.trim()) {
        if (!file) location.assign('/login');
        return;
      }
      let pdf: string | undefined;
      let docx: string | undefined;
      if (file && /\.(pdf|docx)$/i.test(file.name) && file.size < 3 * 1024 * 1024) {
        const word=/\.docx$/i.test(file.name);
        const type=word?'application/vnd.openxmlformats-officedocument.wordprocessingml.document':'application/pdf';
        const url = URL.createObjectURL(file.slice(0,file.size,type));
        try {
          const data = (await blobUrlToDataUrl(url)) ?? undefined;
          if (word) docx = data;
          else pdf = data;
        }
        finally { URL.revokeObjectURL(url); }
      }
      const next = storeScan(sessionStorage, {
        ...carry.current,
        resume, job: jdText, filename: file?.name ?? '', checked: !!result || !!file, pdf, docx,
      });
      if(result)trackReport('signup_click');
      location.assign('/login?next=' + encodeURIComponent(next));
    } catch {
      window.alert('Your browser could not keep this resume during sign-in. Your text is still here. Allow storage in this tab and try again.');
    } finally {
      signingIn.current = false;
    }
  };

  // All sign-in buttons, including the one above this widget, submit the same form.
  const signInForm = <form id="ats-sign-in" onSubmit={event => {
    event.preventDefault();
    void signIn();
  }} />;

  if(loading) return <ScanProgress filename={inputMode==='file'?resumeFile?.name:undefined} review={review}/>;

  if (result && resumeText) {
    return (
      <div data-report="">
        {signInForm}
        <AtsPublicReport preview={preview} job={jdText} carry={carry}
          originalFile={original}
          filename={inputMode==='file'?resumeFile?.name:undefined}
          result={result}
          resumeText={resumeText}
          report={serverReport}
          onReset={reset}
        />
      </div>
    );
  }

  if (!result) {
    return (
      <div className="rounded-xl border border-outline-variant bg-white p-6 sm:p-8">
        {signInForm}
        <div className="flex flex-wrap gap-2 mb-4">
          <button
            type="button"
            onClick={() => setInputMode('file')}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition ${
              inputMode === 'file'
                ? 'bg-primary text-white'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            <Upload className="w-4 h-4 inline mr-1.5" />
            Upload file
          </button>
          <button
            type="button"
            onClick={() => setInputMode('paste')}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition ${
              inputMode === 'paste'
                ? 'bg-primary text-white'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            <ClipboardPaste className="w-4 h-4 inline mr-1.5" />
            Paste text
          </button>
          <button
            type="button"
            onClick={loadSample}
            className="px-4 py-2 rounded-lg text-sm font-medium bg-gray-100 text-gray-600 hover:bg-gray-200 transition ml-auto"
          >
            <BookOpen className="w-4 h-4 inline mr-1.5" />
            Try sample
          </button>
        </div>

        {inputMode === 'file' ? (
          <div
            onDrop={handleDrop}
            onDragOver={(e) => e.preventDefault()}
            onClick={() => fileRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileRef.current?.click();
              }
            }}
            className="mb-6 cursor-pointer rounded-xl border-2 border-dashed border-outline-variant p-8 text-center transition-colors hover:border-primary hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary"
          >
            <input
              ref={fileRef}
              type="file"
              accept={RESUME_FILE_ACCEPT}
              onChange={handleFileChange}
              className="hidden"
            />
            {resumeFile ? (
              <div className="flex items-center justify-center gap-3">
                <FileText className="w-8 h-8 text-[#006a65]" />
                <div className="text-left">
                  <p className="font-medium text-gray-900">{resumeFile.name}</p>
                  <p className="text-sm text-gray-500">
                    {(resumeFile.size / 1024).toFixed(0)} KB — click to change
                  </p>
                </div>
              </div>
            ) : (
              <>
                <Upload className="w-10 h-10 text-gray-300 mx-auto mb-3" />
                <p className="font-medium text-gray-700 mb-1">
                  Drop your resume here or click to browse
                </p>
                <p className="text-sm text-gray-400">PDF, DOC, DOCX, or TXT — max 10MB</p>
              </>
            )}
          </div>
        ) : (
          <div className="mb-6">
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Resume text
            </label>
            <textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="Paste your resume text here (min 50 characters)..."
              rows={12}
              className="w-full px-4 py-3 border rounded-xl text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#006a65]/30 resize-y"
            />
            <p className="text-xs text-gray-400 mt-1">{pasteText.trim().length} characters</p>
          </div>
        )}

        <div className="mb-6">
          <label className="block text-sm font-medium text-gray-700 mb-2">
            <Search className="w-4 h-4 inline mr-1" />
            Job description (optional)
          </label>
          <textarea
            value={jdText}
            onChange={(e) => setJdText(e.target.value)}
            placeholder="Paste a job description for keyword gap analysis..."
            rows={4}
            className="w-full px-4 py-3 border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#006a65]/30 resize-none"
          />
        </div>

        {error && (
          <div className="mb-4 flex items-start gap-2 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg p-3">
            <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
            {error}
          </div>
        )}

        <button
          onClick={()=>void runCheck()}
          disabled={!canSubmit}
          className="btn-primary w-full py-3"
        >
          <BarChart3 className="w-5 h-5" />
          Check my resume score
        </button>
      </div>
    );
  }

  return null;
}

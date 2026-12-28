'use client';
import { useState } from 'react';
import type { AtsCheckResult } from '@/lib/ats-checker';
import type { AtsReport } from '@/lib/ats-report';
import type { SourceFile } from '@/app/_components/ats-report/ResumeSource';
import { AtsScanReport } from '@/app/_components/ats-report/AtsScanReport';
import { copyReview } from '@/lib/ats-review';

export function AtsPublicReport({
  originalFile,
  filename,
  result,
  resumeText,
  onReset,
  report: reportProp,
}: {
  result: AtsCheckResult;
  originalFile: SourceFile | null;
  filename?: string;
  resumeText: string;
  onReset: () => void;
  report?: AtsReport | null;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <AtsScanReport
      guest
      result={result}
      originalFile={originalFile}
      filename={filename}
      report={reportProp}
      studioResume={resumeText}
      onReset={onReset}
      copied={copied}
      onCopy={async () => {
        if (!reportProp) return;
        await navigator.clipboard.writeText(copyReview(reportProp));
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
    />
  );
}

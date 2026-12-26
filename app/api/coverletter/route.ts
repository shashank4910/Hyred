import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/server';
import { getCurrentProfile } from '@/lib/current-user';
import { generateCoverLetter } from '@/lib/gemini';
import { cloudStorage } from '@/lib/cloudflare';
import { generateAndSaveCoverLetterForMatch } from '@/lib/generate-match-cover-letter';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  let body: { match_id?: string; job_description?: string; title?: string; company?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const profile0 = await getCurrentProfile();
  if (!profile0) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  try {
    if (!body?.match_id || cloudStorage()) {
      if (!profile0.resume_text) return NextResponse.json({ error: 'Save your resume first.' }, { status: 400 });
      if (typeof body?.job_description !== 'string' || body.job_description.trim().length < 50 ||
          body.job_description.length > 30000 || typeof body.title !== 'string' || !body.title.trim()) {
        return NextResponse.json({error:'Enter a job title and a description of 50 to 30,000 characters.'}, {status:400});
      }
      const cover_letter = await generateCoverLetter({
        resume: profile0.resume_text, candidateName: profile0.full_name,
        jobTitle: body.title.trim().slice(0,160),
        jobCompany: typeof body.company === 'string' ? body.company.trim().slice(0,160) : null,
        jobDescription: body.job_description.trim(), profileId: profile0.id,
      });
      return NextResponse.json({ok:true, cover_letter});
    }
    const coverLetter = await generateAndSaveCoverLetterForMatch(
      supabaseAdmin(),
      body.match_id,
      profile0.id,
    );
    return NextResponse.json({ ok: true, cover_letter: coverLetter });
  } catch (e) {
    const msg = (e as Error).message;
    const status =
      msg === 'Match not found' ? 404 : msg === 'Profile has no resume_text' ? 400 : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}

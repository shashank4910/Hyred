/**
 * GET /api/profile/resume/original
 * Short-lived signed URL for the user's last uploaded resume FILE
 * (exact PDF/DOCX/… — not a re-styled text PDF).
 */
import { NextResponse } from 'next/server';
import { getCurrentProfile } from '@/lib/current-user';
import { cloudStorage } from '@/lib/cloudflare';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const profile = await getCurrentProfile();
  if (!profile) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const cloud = cloudStorage();
  if (!cloud?.RESUMES) return NextResponse.json({ error: 'Cloudflare R2 is required.' }, { status: 503 });
  const path = profile.resume_original_path;
  const filename = profile.resume_original_filename || 'resume';

  if (!path) {
    return NextResponse.json(
      {
        error: 'no_original',
        message:
          'We do not have your original uploaded file yet (older uploads only kept text). Upload your resume again on My Resume and click Save — then Download will give you the exact file.',
      },
      { status: 404 },
    );
  }

  if (!path.startsWith(profile.id + '/original/') || path.includes('..')) {
    return NextResponse.json({ error: 'no_original' }, {status: 404});
  }
  if (!new URL(req.url).searchParams.has('download')) {
    return NextResponse.json({ok: true, filename, mime: profile.resume_original_mime,
      url: '/api/profile/resume/original?download=1'});
  }
  const object = await cloud.RESUMES.get(path);
  if (!object) return NextResponse.json({error: 'no_original'}, {status: 404});
  return new Response(object.body, {headers: {
    'Cache-Control': 'private, no-store',
    'Content-Type': profile.resume_original_mime || 'application/octet-stream',
    'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(filename),
    'X-Content-Type-Options': 'nosniff',
  }});
}

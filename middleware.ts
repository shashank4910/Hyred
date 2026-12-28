import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUserFromRequest } from './lib/cloudflare-auth';
import { cloudStorage } from './lib/cloudflare';

const PUBLIC_PATHS = ['/login', '/auth', '/privacy', '/terms', '/contact', '/api/auth/signup', '/api/auth/signin', '/api/extension', '/api/ingest', '/api/ats-checker', '/free-tools', '/explore', '/sitemap.xml', '/robots.txt'];

function isPublic(pathname: string): boolean {
  return pathname === '/' || pathname === '/resume-job-description-match' ||
    PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'));
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/favicon') ||
    pathname.startsWith('/static')
  ) {
    return NextResponse.next();
  }

  const response = NextResponse.next({ request: req });
  if (isPublic(pathname)) {
    return response;
  }

  const user = cloudStorage() ? await getCurrentUserFromRequest(req) : null;
  if (!user) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
    }
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};

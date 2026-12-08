import { NextRequest, NextResponse } from 'next/server';

/** First path segments used by the app itself; anything else of tenant-code shape is a tenant login URL. Keep in sync with api platform.controller RESERVED. */
const RESERVED = new Set(['login', 'api', 'dashboard', 'admin', 'attendance', 'clients', 'documents', 'gps', 'hr', 'imports', 'incidents', 'patrols', 'payroll', 'planning', 'posts', 'recruitment', 'reports', 'sites']);

/** https://host/<tenant> shows the login page for that tenant (URL stays /<tenant>). */
export function middleware(req: NextRequest) {
  const seg = req.nextUrl.pathname.slice(1).replace(/\/$/, '');
  if (RESERVED.has(seg.toLowerCase()) || !/^[A-Za-z][A-Za-z0-9_]{1,30}$/.test(seg)) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = '/login';
  url.searchParams.set('tenant', seg.toUpperCase());
  return NextResponse.rewrite(url);
}

export const config = { matcher: ['/:tenant'] };

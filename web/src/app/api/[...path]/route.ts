import { NextRequest, NextResponse } from 'next/server';

/**
 * Same-origin proxy to the S3 API. The API URL is read at RUNTIME (API_INTERNAL_URL).
 * The JWT lives only in an httpOnly cookie — never exposed to client JavaScript.
 */
export const dynamic = 'force-dynamic';
const COOKIE = 's3_session';

async function handle(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const target = `${process.env.API_INTERNAL_URL || 'http://localhost:4000'}/api/${path.map(encodeURIComponent).join('/')}${req.nextUrl.search}`;
  const isLogin = path.join('/') === 'auth/login';
  const isLogout = path.join('/') === 'auth/logout';
  const headers: Record<string, string> = { 'x-forwarded-for': req.headers.get('x-forwarded-for') ?? '', 'user-agent': req.headers.get('user-agent') ?? '' };
  const ct = req.headers.get('content-type');
  if (ct) headers['content-type'] = ct;
  const token = req.cookies.get(COOKIE)?.value;
  if (token && !isLogin) headers.authorization = `Bearer ${token}`;
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.from(await req.arrayBuffer());
  let upstream: Response;
  try {
    upstream = await fetch(target, { method: req.method, headers, body, redirect: 'manual', cache: 'no-store' });
  } catch {
    return NextResponse.json({ error: 'API_UNAVAILABLE', message: 'API unavailable' }, { status: 502 });
  }
  const secure = (req.headers.get('x-forwarded-proto') ?? req.nextUrl.protocol.replace(':', '')) === 'https';
  if (isLogin && upstream.ok) {
    const data = await upstream.json();
    const res = NextResponse.json({ user: data.user, tenant: data.tenant });
    res.cookies.set(COOKIE, data.token, { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: 8 * 3600 });
    return res;
  }
  if (isLogout) {
    const res = NextResponse.json({ ok: true });
    res.cookies.set(COOKIE, '', { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: 0 });
    return res;
  }
  const out = new NextResponse(upstream.body, { status: upstream.status });
  for (const h of ['content-type', 'content-disposition', 'content-length']) {
    const v = upstream.headers.get(h);
    if (v) out.headers.set(h, v);
  }
  if (upstream.status === 401) out.cookies.set(COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 });
  return out;
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };

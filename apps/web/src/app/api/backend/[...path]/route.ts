import { NextRequest, NextResponse } from 'next/server';
import { apiUrl, isSameOrigin, setAuthCookies } from '@/lib/auth-proxy';

type Context = { params: Promise<{ path: string[] }> };
const allowedMethods = new Set(['GET', 'POST', 'PATCH', 'PUT', 'DELETE']);

async function proxy(request: NextRequest, context: Context) {
  const method = request.method.toUpperCase();
  if (!allowedMethods.has(method)) return NextResponse.json({ message: 'Method not allowed' }, { status: 405 });
  if (!['GET', 'HEAD'].includes(method) && !isSameOrigin(request)) return NextResponse.json({ message: 'Request origin rejected' }, { status: 403 });
  const access = request.cookies.get('workplace_access')?.value;
  const refreshToken = request.cookies.get('workplace_refresh')?.value;
  let rotated: { accessToken: string; refreshToken: string; expiresIn?: number } | undefined;
  if (!access) return NextResponse.json({ message: 'Sign in required' }, { status: 401 });
  const { path } = await context.params;
  if (path[0] === 'auth' && path[1] !== 'me') return NextResponse.json({ message: 'Use the web authentication flow' }, { status: 404 });
  const destination = `${apiUrl(`/${path.map(encodeURIComponent).join('/')}`)}${new URL(request.url).search}`;
  const body = ['GET', 'HEAD'].includes(method) ? undefined : await request.arrayBuffer();
  const headers = new Headers({ authorization: `Bearer ${access}` });
  const contentType = request.headers.get('content-type');
  const accept = request.headers.get('accept');
  if (contentType) headers.set('content-type', contentType);
  if (accept) headers.set('accept', accept);
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) headers.set('x-forwarded-for', forwarded);

  let upstream = await fetch(destination, { method, headers, body, cache: 'no-store' });
  if (upstream.status === 401 && refreshToken && method !== 'GET') {
    const refreshed = await fetch(apiUrl('/auth/refresh'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refreshToken }), cache: 'no-store' });
    if (refreshed.ok) {
      const nextTokens = await refreshed.json() as { accessToken: string; refreshToken: string; expiresIn?: number };
      rotated = nextTokens;
      headers.set('authorization', `Bearer ${nextTokens.accessToken}`);
      upstream = await fetch(destination, { method, headers, body, cache: 'no-store' });
    }
  }
  const responseHeaders = new Headers();
  const responseType = upstream.headers.get('content-type');
  if (responseType) responseHeaders.set('content-type', responseType);
  responseHeaders.set('cache-control', 'no-store, private');
  const response = new NextResponse(upstream.status === 204 ? null : upstream.body, { status: upstream.status, headers: responseHeaders });
  if (rotated) setAuthCookies(response, rotated);
  else if (upstream.status === 401) { response.cookies.delete('workplace_access'); response.cookies.delete('workplace_refresh'); }
  return response;
}

export const GET = proxy;
export const POST = proxy;
export const PATCH = proxy;
export const PUT = proxy;
export const DELETE = proxy;

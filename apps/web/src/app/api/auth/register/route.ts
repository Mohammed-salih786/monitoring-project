import { NextRequest, NextResponse } from 'next/server';
import { apiUrl, isSameOrigin, setAuthCookies } from '@/lib/auth-proxy';

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return NextResponse.json({ message: 'Request origin rejected' }, { status: 403 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ message: 'Invalid request' }, { status: 400 }); }
  const upstream = await fetch(apiUrl('/auth/register'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' });
  const result = await upstream.json().catch(() => ({}));
  if (!upstream.ok) return NextResponse.json({ message: result.message ?? 'Registration failed' }, { status: upstream.status });
  const response = NextResponse.json({ user: result.user }, { status: upstream.status });
  setAuthCookies(response, result);
  return response;
}

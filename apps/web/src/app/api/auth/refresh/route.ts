import { NextRequest, NextResponse } from 'next/server';
import { apiUrl, isSameOrigin, setAuthCookies } from '@/lib/auth-proxy';

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return NextResponse.json({ message: 'Request origin rejected' }, { status: 403 });
  const token = request.cookies.get('workplace_refresh')?.value;
  if (!token) return NextResponse.json({ message: 'Sign in required' }, { status: 401 });
  const upstream = await fetch(apiUrl('/auth/refresh'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refreshToken: token }), cache: 'no-store' });
  const result = await upstream.json().catch(() => ({}));
  if (!upstream.ok) {
    const response = NextResponse.json({ message: 'Session expired. Sign in again.' }, { status: 401 });
    response.cookies.delete('workplace_access');
    response.cookies.delete('workplace_refresh');
    return response;
  }
  const response = NextResponse.json({ user: result.user });
  setAuthCookies(response, result);
  return response;
}

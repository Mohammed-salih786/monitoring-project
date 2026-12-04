import { NextRequest, NextResponse } from 'next/server';
import { apiUrl, isSameOrigin, setAuthCookies } from '@/lib/auth-proxy';

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return NextResponse.json({ message: 'Request origin rejected' }, { status: 403 });
  const body = await request.json().catch(() => null);
  if (!body) return NextResponse.json({ message: 'Invalid request' }, { status: 400 });
  const upstream = await fetch(apiUrl('/auth/invitations/accept'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' });
  const result = await upstream.json().catch(() => ({}));
  if (!upstream.ok) return NextResponse.json({ message: result.message ?? 'Invitation could not be accepted' }, { status: upstream.status });
  const response = NextResponse.json({ user: result.user });
  setAuthCookies(response, result);
  return response;
}

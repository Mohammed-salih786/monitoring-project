import { NextRequest, NextResponse } from 'next/server';
import { apiUrl, isSameOrigin } from '@/lib/auth-proxy';

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return NextResponse.json({ message: 'Request origin rejected' }, { status: 403 });
  const refreshToken = request.cookies.get('workplace_refresh')?.value;
  if (refreshToken) {
    const refreshed = await fetch(apiUrl('/auth/refresh'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refreshToken }), cache: 'no-store' });
    if (refreshed.ok) {
      const tokens = await refreshed.json();
      await fetch(apiUrl('/auth/logout'), { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${tokens.accessToken}` }, body: JSON.stringify({ refreshToken: tokens.refreshToken }), cache: 'no-store' });
    }
  }
  const response = NextResponse.json({ success: true });
  response.cookies.delete('workplace_access');
  response.cookies.delete('workplace_refresh');
  return response;
}

import { NextRequest, NextResponse } from 'next/server';

export function isSameOrigin(request: NextRequest) {
  const origin = request.headers.get('origin');
  const allowed = (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(',').map((value) => value.trim());
  return !!origin && allowed.includes(origin);
}

export function apiUrl(path: string) {
  return `${(process.env.API_ORIGIN ?? 'http://localhost:4000/api/v1').replace(/\/$/, '')}${path}`;
}

export function setAuthCookies(response: NextResponse, tokens: { accessToken: string; refreshToken: string; expiresIn?: number }) {
  response.headers.set('Cache-Control', 'no-store, private');
  response.headers.set('Pragma', 'no-cache');
  const secure = process.env.NODE_ENV === 'production';
  response.cookies.set('workplace_access', tokens.accessToken, { httpOnly: true, secure, sameSite: 'strict', path: '/', maxAge: tokens.expiresIn ?? 900 });
  response.cookies.set('workplace_refresh', tokens.refreshToken, { httpOnly: true, secure, sameSite: 'strict', path: '/', maxAge: 30 * 86400 });
}

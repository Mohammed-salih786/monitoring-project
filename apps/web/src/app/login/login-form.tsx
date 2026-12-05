'use client';

import { FormEvent, useRef, useState } from 'react';
import Link from 'next/link';
import Script from 'next/script';
import { useRouter } from 'next/navigation';
import { roleHome } from '@/lib/role-home';

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (options: { client_id: string; callback: (response: { credential: string }) => void }) => void;
          renderButton: (element: HTMLElement, options: { theme: string; size: string; width: number; text: string }) => void;
        };
      };
    };
  }
}

export default function LoginForm({ expectedRole }: { expectedRole?: 'ADMIN' | 'EMPLOYEE' } = {}) {
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const googleButton = useRef<HTMLDivElement>(null);
  function initGoogle() {
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    if (!clientId || !googleButton.current || !window.google) return;
    window.google.accounts.id.initialize({ client_id: clientId, callback: (response) => { void googleLogin(response.credential); } });
    googleButton.current.replaceChildren();
    window.google.accounts.id.renderButton(googleButton.current, { theme: 'outline', size: 'large', width: Math.min(320, googleButton.current.clientWidth), text: 'signin_with' });
  }
  async function googleLogin(idToken: string) {
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/auth/google', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken }) });
      const data = await response.json();
      if (!response.ok) { setError(Array.isArray(data.message) ? data.message[0] : data.message ?? 'Google sign-in failed.'); return; }
      if (expectedRole && data.user?.role !== expectedRole) { await fetch('/api/auth/logout', { method: 'POST' }); setError('This account does not have access to this sign-in page. Use the correct role sign-in.'); return; }
      router.push(roleHome(data.user?.role));
    } catch { setError('Unable to reach the sign-in service. Try again.'); }
    finally { setBusy(false); }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: form.get('email'), password: form.get('password') }) });
      const data = await response.json();
      if (!response.ok) { setError(Array.isArray(data.message) ? data.message[0] : data.message ?? 'Sign in failed.'); return; }
      if (expectedRole && data.user?.role !== expectedRole) { await fetch('/api/auth/logout', { method: 'POST' }); setError('This account does not have access to this sign-in page. Use the correct role sign-in.'); return; }
      router.push(roleHome(data.user?.role));
    } catch { setError('Unable to reach the sign-in service. Try again.'); }
    finally { setBusy(false); }
  }
  return <><form className="login-form" onSubmit={submit}><label>Email address<input name="email" type="email" autoComplete="username" required maxLength={254} /></label><label>Password<input name="password" type="password" autoComplete="current-password" required minLength={12} maxLength={200} /></label>{error && <p className="form-error" role="alert">{error}</p>}<button className="primary-button login-submit" disabled={busy}>{busy ? 'Signing inâ€¦' : 'Sign in'}</button><Link className="forgot-link" href="/reset-password">Forgot your password?</Link><p className="invite-note">Employees can create an account from the registration page.</p></form>{process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID && <div className="google-auth"><Script src="https://accounts.google.com/gsi/client" strategy="afterInteractive" onLoad={initGoogle} /><div ref={googleButton} /><noscript>Enable JavaScript to sign in with Google.</noscript></div>}</>;
}




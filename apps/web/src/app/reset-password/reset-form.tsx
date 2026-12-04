'use client';

import { FormEvent, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';

export default function ResetForm() {
  const token = useSearchParams().get('token') ?? '';
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    const form = new FormData(event.currentTarget);
    const path = token ? '/api/auth/password/reset' : '/api/auth/password/forgot';
    const body = token ? { token, password: form.get('password') } : { email: form.get('email') };
    try {
      const response = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const data = await response.json();
      if (!response.ok) { setError(Array.isArray(data.message) ? data.message[0] : data.message ?? 'The request could not be completed.'); return; }
      if (token) { setNotice('Password updated. Sign in with your new password.'); }
      else setNotice(data.message ?? 'If an account can be recovered with that email, instructions will be sent.');
    } catch { setError('Unable to reach the account service. Try again.'); }
    finally { setBusy(false); }
  }
  return <form className="login-form" onSubmit={submit}>{token ? <label>New password<input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={200} /></label> : <label>Email address<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>}{error && <p className="form-error" role="alert">{error}</p>}{notice && <p className="form-notice" role="status">{notice}</p>}<button className="primary-button login-submit" disabled={busy}>{busy ? 'Please wait…' : token ? 'Set new password' : 'Send reset link'}</button><Link className="forgot-link" href="/login">Back to sign in</Link></form>;
}

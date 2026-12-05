'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { roleHome } from '@/lib/role-home';

export default function AcceptInvitationForm({ token }: { token: string }) {
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch('/api/auth/accept-invitation', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, name: form.get('name'), email: form.get('email'), password: form.get('password') }) });
      const data = await response.json();
      if (!response.ok) { setError(Array.isArray(data.message) ? data.message[0] : data.message ?? 'Invitation could not be accepted.'); return; }
      router.push(roleHome(data.user?.role));
    } catch { setError('Unable to reach the invitation service. Try again.'); }
    finally { setBusy(false); }
  }
  return <form className="login-form" onSubmit={submit}><label>Full name<input name="name" autoComplete="name" required maxLength={120} /></label><label>Email address<input name="email" type="email" autoComplete="email" required maxLength={254} /></label><label>Password<input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={200} /></label>{error && <p className="form-error" role="alert">{error}</p>}<button className="primary-button login-submit" disabled={busy}>{busy ? 'Creating account...' : 'Create account'}</button></form>;
}


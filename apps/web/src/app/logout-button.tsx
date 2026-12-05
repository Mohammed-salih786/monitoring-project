'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function LogoutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function logout() {
    if (busy) return;
    setBusy(true);
    try { await fetch('/api/auth/logout', { method: 'POST' }); } catch { /* Clear the local session even when the API is unavailable. */ } finally {
      router.replace('/login');
      router.refresh();
    }
  }
  return <button className="logout-action" type="button" onClick={() => void logout()} disabled={busy} aria-label="Log out">{busy ? 'Logging out...' : 'Log out'}</button>;
}

'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api-client';
import { roleHome } from '@/lib/role-home';

export default function RoleRouter() {
  const router = useRouter();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      void apiFetch('auth/me').then(async response => {
        if (response.status === 401) { router.replace('/login'); return; }
        if (!response.ok) throw new Error('Your workspace could not be loaded.');
        const data = await response.json();
        router.replace(roleHome(data.user?.role));
      }).catch(() => { if (active) setError('Your workspace could not be loaded. Please try again.'); });
    }, 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [router]);
  return <main className='work-page'><section className='work-content'><div className='work-heading'><div><div className='eyebrow'>WORKPLACE</div><h1>Opening your workspace<span className='heading-period'>.</span></h1><p>{error || 'Checking your account and permissions...'}</p></div></div>{error && <button className='primary-button' onClick={() => window.location.reload()}>Try again</button>}</section></main>;
}

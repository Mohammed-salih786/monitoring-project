'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api-client';
import { roleHome } from '@/lib/role-home';
import LogoutButton from '../logout-button';

type User = { name: string; role: string };
const actions = [{ href: '/my-work', title: 'My work', detail: 'Add daily tasks, record hours, and track your work.' }, { href: '/attendance', title: 'Time & attendance', detail: 'Check in or out and review your attendance history.' }, { href: '/leave', title: 'Leave', detail: 'Request time away and follow its approval status.' }];

export default function EmployeePanel() {
  const router = useRouter(); const [user, setUser] = useState<User | null>(null); const [error, setError] = useState('');
  useEffect(() => { let active = true; const timer = window.setTimeout(() => { void apiFetch('auth/me').then(async r => { if (r.status === 401) { router.replace('/login'); return; } if (!r.ok) throw new Error(); const d = await r.json(); if (d.user.role !== 'EMPLOYEE') { router.replace(roleHome(d.user.role)); return; } if (active) setUser(d.user); }).catch(() => { if (active) setError('Your account could not be loaded. Please try again.'); }); }, 0); return () => { active = false; window.clearTimeout(timer); }; }, [router]);
  return <main className='work-page'><header className='work-top'><Link className='work-brand' href='/employee'>workplace<span className='brand-dot'>.</span></Link><span>Employee workspace</span><LogoutButton /></header><section className='work-content'><div className='work-heading'><div><div className='eyebrow'>EMPLOYEE WORKSPACE</div><h1>{user ? `Hello, ${user.name}` : 'Your workday'}<span className='heading-period'>.</span></h1><p>Your personal tasks, time, attendance, and leave in one place.</p></div></div>{error && <div className='work-error' role='alert'>{error}</div>}<div className='role-panel-grid'>{actions.map(a => <Link className='role-panel-card' href={a.href} key={a.href}><span className='eyebrow'>YOUR WORKSPACE</span><h2>{a.title}</h2><p>{a.detail}</p><span className='role-panel-link'>Open section ?</span></Link>)}</div></section></main>;
}

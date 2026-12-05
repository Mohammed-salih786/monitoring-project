'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api-client';
import { roleHome } from '@/lib/role-home';
import LogoutButton from '../logout-button';

type User = { name: string; role: string };
const actions = [{ href: '/team', title: 'Employee directory', detail: 'Invite employees, review the directory, and archive accounts.' }, { href: '/attendance', title: 'Attendance', detail: 'Review recorded attendance and check-in activity.' }, { href: '/leave', title: 'Leave approvals', detail: 'Review and approve leave requests.' }];

export default function AdminPanel() {
  const router = useRouter(); const [user, setUser] = useState<User | null>(null); const [error, setError] = useState('');
  useEffect(() => { let active = true; const timer = window.setTimeout(() => { void apiFetch('auth/me').then(async r => { if (r.status === 401) { router.replace('/login'); return; } if (!r.ok) throw new Error(); const d = await r.json(); if (d.user.role !== 'ADMIN') { router.replace(roleHome(d.user.role)); return; } if (active) setUser(d.user); }).catch(() => { if (active) setError('Your account could not be loaded. Please try again.'); }); }, 0); return () => { active = false; window.clearTimeout(timer); }; }, [router]);
  return <main className='work-page'><header className='work-top'><Link className='work-brand' href='/admin'>workplace<span className='brand-dot'>.</span></Link><span>Admin console</span><LogoutButton /></header><section className='work-content'><div className='work-heading'><div><div className='eyebrow'>ADMINISTRATION</div><h1>{user ? `Welcome, ${user.name}` : 'Admin workspace'}<span className='heading-period'>.</span></h1><p>Manage your team and review attendance and leave from your admin workspace.</p></div></div>{error && <div className='work-error' role='alert'>{error}</div>}<div className='role-panel-grid'>{actions.map(a => <Link className='role-panel-card' href={a.href} key={a.href}><span className='eyebrow'>ADMIN TOOLS</span><h2>{a.title}</h2><p>{a.detail}</p><span className='role-panel-link'>Open section ?</span></Link>)}</div></section></main>;
}

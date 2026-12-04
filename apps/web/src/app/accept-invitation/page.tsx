import { Suspense } from 'react';
import Link from 'next/link';
import InvitationFormWithToken from './token-form';
import '../login/login.css';

export const metadata = { title: 'Accept invitation · Workplace', referrer: 'no-referrer' as const };

function InvitationContent() {
  return <Suspense fallback={<div className="auth-card">Loading invitation…</div>}><InvitationFormWithToken /></Suspense>;
}

export default function AcceptInvitationPage() {
  return <main className="auth-page"><Link className="brand auth-brand" href="/"><span className="brand-mark">W</span><span>workplace<span className="brand-dot">.</span></span></Link><section className="auth-card"><div className="auth-kicker">INVITATION</div><h1>Join your workspace</h1><p>Set up your account to get started.</p><InvitationContent /><Link className="forgot-link" href="/login">Already have an account? Sign in</Link></section></main>;
}

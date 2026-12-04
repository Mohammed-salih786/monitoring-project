import { Suspense } from 'react';
import Link from 'next/link';
import ResetForm from './reset-form';
import '../login/login.css';

export const metadata = { title: 'Reset password · Workplace', referrer: 'no-referrer' as const };

export default function ResetPasswordPage() {
  return <main className="auth-page"><Link className="brand auth-brand" href="/"><span className="brand-mark">W</span><span>workplace<span className="brand-dot">.</span></span></Link><section className="auth-card"><div className="auth-kicker">ACCOUNT RECOVERY</div><h1>Reset your password</h1><p>We’ll email a single-use reset link if the account can be recovered.</p><Suspense fallback={<div>Loading form…</div>}><ResetForm /></Suspense></section></main>;
}

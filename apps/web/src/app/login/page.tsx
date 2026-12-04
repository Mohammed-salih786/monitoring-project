import LoginForm from './login-form';
import Link from 'next/link';
import './login.css';

export const metadata = { title: 'Sign in · Workplace' };

export default function LoginPage() {
  return <main className="auth-page"><Link className="brand auth-brand" href="/"><span className="brand-mark">W</span><span>workplace<span className="brand-dot">.</span></span></Link><section className="auth-card"><div className="auth-kicker">YOUR WORKSPACE</div><h1>Welcome back</h1><p>Sign in to continue to your workspace.</p><LoginForm /></section><footer className="auth-footer">Secure workspace access · Asia/Kolkata</footer></main>;
}

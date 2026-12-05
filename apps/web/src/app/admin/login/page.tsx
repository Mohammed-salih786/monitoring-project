import Link from 'next/link';
import LoginForm from '../../login/login-form';
import '../../login/login.css';
export const metadata = { title: 'Admin sign in · Workplace' };
export default function AdminLoginPage() { return <main className="auth-page"><Link className="brand auth-brand" href="/"><span className="brand-mark">W</span><span>workplace<span className="brand-dot">.</span></span></Link><section className="auth-card"><div className="auth-kicker">ADMIN WORKSPACE</div><h1>Admin sign in</h1><p>Sign in to manage your organization.</p><LoginForm expectedRole="ADMIN" /><Link className="forgot-link auth-bottom-link" href="/employee/login">Employee sign in</Link><Link className="forgot-link auth-bottom-link" href="/admin/register">Admin registration</Link></section></main>; }

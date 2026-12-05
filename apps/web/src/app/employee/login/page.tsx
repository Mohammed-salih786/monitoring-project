import Link from 'next/link';
import LoginForm from '../../login/login-form';
import '../../login/login.css';
export const metadata = { title: 'Employee sign in · Workplace' };
export default function EmployeeLoginPage() { return <main className="auth-page"><Link className="brand auth-brand" href="/"><span className="brand-mark">W</span><span>workplace<span className="brand-dot">.</span></span></Link><section className="auth-card"><div className="auth-kicker">EMPLOYEE WORKSPACE</div><h1>Employee sign in</h1><p>Sign in to continue to your personal workspace.</p><LoginForm expectedRole="EMPLOYEE" /><Link className="forgot-link auth-bottom-link" href="/admin/login">Admin sign in</Link><Link className="forgot-link auth-bottom-link" href="/employee/register">New employee registration</Link></section></main>; }

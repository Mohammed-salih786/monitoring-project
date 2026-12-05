import Link from 'next/link';
import InvitationTokenForm from './invitation-token-form';
import '../../login/login.css';
export const metadata = { title: 'Employee registration · Workplace', referrer: 'no-referrer' as const };
export default function EmployeeRegisterPage() { return <main className="auth-page"><Link className="brand auth-brand" href="/"><span className="brand-mark">W</span><span>workplace<span className="brand-dot">.</span></span></Link><section className="auth-card"><div className="auth-kicker">EMPLOYEE REGISTRATION</div><h1>Join your workspace</h1><p>Ask your Admin for an invitation. Enter the token from your invitation email to securely set up your account.</p><InvitationTokenForm /><Link className="forgot-link auth-bottom-link" href="/employee/login">Already registered? Employee sign in</Link></section></main>; }

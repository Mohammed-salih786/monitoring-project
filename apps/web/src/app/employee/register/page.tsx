import Link from 'next/link';
import InvitationTokenForm from './invitation-token-form';
import '../../login/login.css';
export const metadata = { title: 'Employee registration · Workplace', referrer: 'no-referrer' as const };
export default function EmployeeRegisterPage() { return <main className="auth-page"><Link className="brand auth-brand" href="/"><span className="brand-mark">W</span><span>workplace<span className="brand-dot">.</span></span></Link><section className="auth-card"><div className="auth-kicker">EMPLOYEE REGISTRATION</div><h1>Create your account</h1><p>Fill in your details. Your account is created only when you open the secure invitation link sent by your Admin.</p><InvitationTokenForm /><Link className="forgot-link auth-bottom-link" href="/employee/login">Already registered? Employee sign in</Link></section></main>; }

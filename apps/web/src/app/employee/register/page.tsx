import Link from 'next/link';
import EmployeeRegisterForm from './register-form';
import '../../login/login.css';
export const metadata = { title: 'Employee registration · Workplace', referrer: 'no-referrer' as const };
export default function EmployeeRegisterPage() { return <main className="auth-page"><Link className="brand auth-brand" href="/"><span className="brand-mark">W</span><span>workplace<span className="brand-dot">.</span></span></Link><section className="auth-card"><div className="auth-kicker">EMPLOYEE REGISTRATION</div><h1>Create your account</h1><p>Enter your details to create an employee account.</p><EmployeeRegisterForm /><Link className="forgot-link auth-bottom-link" href="/employee/login">Already registered? Employee sign in</Link></section></main>; }

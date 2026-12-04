import { Suspense } from 'react';
import { cookies } from 'next/headers';
import { connection } from 'next/server';
import { redirect } from 'next/navigation';
import LeaveScreen from './screen';
async function Guarded(){await connection();const c=await cookies();if(!c.has('workplace_access')&&!c.has('workplace_refresh'))redirect('/login');return <LeaveScreen/>}
export default function LeavePage(){return <Suspense fallback={<main className="auth-page"><div className="auth-card">Loading leave…</div></main>}><Guarded/></Suspense>}

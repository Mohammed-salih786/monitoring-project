'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import LogoutButton from '../logout-button';
import { useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api-client';
import './work.css';
import './work-overrides.css';

type User = { id: string; name: string; role: 'ADMIN' | 'MANAGER' | 'EMPLOYEE'; timezone: string; workValueEnabled: boolean; currencyCode: string };
type Task = { id: string; title: string; descriptionHtml: string | null; status: string; priority: string; executionDate: string; assignee: { id: string; name: string }; projectTag?: { name: string } | null; proofs: { id: string; url: string }[]; logs?: WorkLog[] };
type Timer = { id: string; taskId: string | null; startedAt: string; pausedAt: string | null; accumulatedMs: string | number; task?: { title: string } | null } | null;
type WorkLog = { id: string; hours: string; workValue: string | null; currencyCode: string | null; approvalStatus: string; note: string | null; loggedAt: string };
const statuses = ['TODO','IN_PROGRESS','UNDER_REVIEW','COMPLETED','BLOCKED'];
const statusLabels: Record<string,string> = { TODO:'To-do', IN_PROGRESS:'In progress', UNDER_REVIEW:'Under review', COMPLETED:'Completed', BLOCKED:'Blocked' };
const priorities = ['LOW','MEDIUM','HIGH','URGENT'];

function dateInZone(zone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export default function MyWork() {
  const router=useRouter();
  const [user,setUser]=useState<User|null>(null),[tasks,setTasks]=useState<Task[]>([]),[timer,setTimer]=useState<Timer>(null),[logs,setLogs]=useState<Record<string,WorkLog[]>>({});
  const [loading,setLoading]=useState(true),[error,setError]=useState(''),[showCreate,setShowCreate]=useState(false),[saving,setSaving]=useState(false),[logTask,setLogTask]=useState<string|null>(null),[logError,setLogError]=useState('');
  const reload=useCallback(async()=>{
    setError('');
    const profileRes=await apiFetch('auth/me');
    if(profileRes.status===401){router.replace('/login');return;}
    if(!profileRes.ok) throw new Error('Could not load your profile.');
    const profile=await profileRes.json() as {user:User}; setUser(profile.user);
    const [taskRes,timerRes]=await Promise.all([apiFetch(`tasks?from=${dateInZone(profile.user.timezone)}&to=${dateInZone(profile.user.timezone)}`),apiFetch('timer')]);
    if(!taskRes.ok||!timerRes.ok) throw new Error('Could not load your work. Please retry.');
    const taskData=await taskRes.json() as Task[]; setTasks(taskData); setTimer(await timerRes.json() as Timer);
    const next:Record<string,WorkLog[]>={}; for(const task of taskData) if(task.logs?.length) next[task.id]=task.logs; setLogs(next);
  },[router]);
  useEffect(()=>{let cancelled=false;const handle=window.setTimeout(()=>{reload().catch((e:unknown)=>setError(e instanceof Error?e.message:'Unable to load work.')).finally(()=>{if(!cancelled)setLoading(false);});},0);return()=>{cancelled=true;window.clearTimeout(handle);};},[reload]);

  async function createTask(event:FormEvent<HTMLFormElement>){event.preventDefault();if(!user)return;setSaving(true);setError('');const f=new FormData(event.currentTarget);try{const r=await apiFetch('tasks',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({title:f.get('title'),priority:f.get('priority'),executionDate:f.get('executionDate'),assigneeId:user.id})});if(!r.ok){const d=await r.json();throw new Error(Array.isArray(d.message)?d.message[0]:d.message??'Could not create task.');}setShowCreate(false);await reload();}catch(e){setError(e instanceof Error?e.message:'Could not create task.');}finally{setSaving(false);}}
  async function changeStatus(taskId:string,status:string){const r=await apiFetch(`tasks/${taskId}/status`,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({status})});if(!r.ok){setError('Status could not be updated.');return;}await reload();}
  async function timerAction(task:Task,action:'start'|'pause'|'stop'){setError('');const options:RequestInit={method:'POST',headers:{'content-type':'application/json'}};if(action==='start')options.body=JSON.stringify({taskId:task.id});const r=await apiFetch(`timer/${action}`,options);if(!r.ok){const d=await r.json().catch(()=>({}));setError(Array.isArray(d.message)?d.message[0]:d.message??'Timer could not be updated.');return;}await reload();}
  async function activeTimerAction(action:'start'|'pause'|'stop'){if(!timer)return;setError('');const options:RequestInit={method:'POST',headers:{'content-type':'application/json'}};if(action==='start'&&timer.taskId)options.body=JSON.stringify({taskId:timer.taskId});const r=await apiFetch(`timer/${action}`,options);if(!r.ok){const d=await r.json().catch(()=>({}));setError(Array.isArray(d.message)?d.message[0]:d.message??'Timer could not be updated.');return;}await reload();}
  async function createLog(event:FormEvent<HTMLFormElement>){event.preventDefault();if(!logTask)return;setSaving(true);setLogError('');const f=new FormData(event.currentTarget);const body:Record<string,string>={hours:String(f.get('hours')),note:String(f.get('note')??'')};const value=String(f.get('workValue')??'').trim();if(value){body.workValue=value;body.currencyCode=String(f.get('currencyCode')||user?.currencyCode||'INR');}const r=await apiFetch(`tasks/${logTask}/logs`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});if(!r.ok){const d=await r.json().catch(()=>({}));setLogError(Array.isArray(d.message)?d.message[0]:d.message??'Hours could not be saved.');setSaving(false);return;}setLogTask(null);setSaving(false);await reload();}
  const today=user?dateInZone(user.timezone):'';

  return <main className="work-page"><header className="work-top"><Link href="/" className="work-brand"><span className="brand-mark">W</span><span>workplace<span className="brand-dot">.</span></span></Link><Link href="/" className="back-overview">← Overview</Link><LogoutButton /></header><section className="work-content"><div className="work-heading"><div><div className="eyebrow">{today||'TODAY'}</div><h1>My work<span className="heading-period">.</span></h1><p>Today’s tasks, time and work logs.</p></div><button className="primary-button" onClick={()=>setShowCreate(!showCreate)}>＋ New task</button></div>
    {error&&<div className="work-error" role="alert">{error}</div>}
    {showCreate&&<form className="work-form create-task-form" onSubmit={createTask}><h2>Create a task</h2><label>Title<input name="title" required maxLength={180} autoFocus /></label><div className="work-form-row"><label>Priority<select name="priority" defaultValue="MEDIUM">{priorities.map(p=><option key={p} value={p}>{p[0]+p.slice(1).toLowerCase()}</option>)}</select></label><label>Execution date<input name="executionDate" type="date" defaultValue={today} required /></label></div><div className="form-actions"><button type="button" className="secondary-button" onClick={()=>setShowCreate(false)}>Cancel</button><button className="primary-button" disabled={saving}>{saving?'Saving…':'Create task'}</button></div></form>}
    {loading?<div className="work-empty">Loading your work…</div>:tasks.length===0?<section className="work-empty"><span className="work-empty-icon">＋</span><h2>No tasks for today</h2><p>Create a task to plan your work. Logged hours and work value stay attached to the task where they were entered.</p><button className="primary-button" onClick={()=>setShowCreate(true)}>Create your first task</button></section>:<div className="task-list">{tasks.map((task)=>{const active=timer?.taskId===task.id;return <article className="work-task" key={task.id}><div className="task-card-top"><div><span className={`priority-pill priority-${task.priority.toLowerCase()}`}>{task.priority}</span><time>{task.executionDate.slice(0,10)}</time></div><select aria-label={`Status for ${task.title}`} value={task.status} onChange={e=>changeStatus(task.id,e.target.value)}>{statuses.map(s=><option key={s} value={s}>{statusLabels[s]}</option>)}</select></div><h2>{task.title}</h2>{task.descriptionHtml&&<div className="task-description" dangerouslySetInnerHTML={{__html:task.descriptionHtml}}/>}<div className="task-meta"><span>Assigned to {task.assignee.name}</span>{task.projectTag&&<span>· {task.projectTag.name}</span>}{task.proofs.map(p=><a key={p.id} href={p.url} target="_blank" rel="noreferrer">Proof ↗</a>)}</div><div className="task-actions">{!timer||active?<div className="timer-controls">{!active||timer?.pausedAt?<button className="timer-button" onClick={()=>timerAction(task,'start')}>{active?'Resume timer':'Start timer'}</button>:<button className="timer-button pause" onClick={()=>timerAction(task,'pause')}>Pause</button>}{active&&<button className="timer-button stop" onClick={()=>timerAction(task,'stop')}>Stop & log time</button>}</div>:<span className="timer-other">Timer running on {timer.task?.title??'another task'}</span>}<button className="log-button" onClick={()=>{setLogTask(task.id);setLogError('');}}>＋ Log hours</button></div>{logs[task.id]?.length>0&&<div className="work-log-list"><strong>Recent logs</strong>{logs[task.id].map(log=><div className="work-log-row" key={log.id}><span>{log.hours} h · {log.loggedAt.slice(0,10)}</span><span>{log.workValue!==null?`${log.workValue} ${log.currencyCode}`:'Value not entered'}</span><em>{log.approvalStatus.toLowerCase()}</em></div>)}</div>}</article>})}</div>}
    {timer&&!tasks.some(t=>t.id===timer.taskId)&&<div className="active-timer-banner"><span>A timer is active for {timer.task?.title??'a task outside today’s list'}.</span><div>{timer.pausedAt?<button onClick={()=>activeTimerAction('start')}>Resume</button>:<button onClick={()=>activeTimerAction('pause')}>Pause</button>}<button onClick={()=>activeTimerAction('stop')}>Stop & log time</button></div></div>}
    {logTask&&<div className="modal-backdrop" role="presentation"><form className="work-form log-modal" onSubmit={createLog}><h2>Log work hours</h2><label>Hours<input name="hours" inputMode="decimal" pattern="[0-9]+([.][0-9]{1,4})?" placeholder="e.g. 1.5" required /></label>{user?.workValueEnabled&&<div className="work-form-row"><label>Work value<input name="workValue" inputMode="decimal" pattern="[0-9]+([.][0-9]{1,4})?" placeholder="Enter value" /></label><label>Currency<input name="currencyCode" defaultValue={user.currencyCode} maxLength={3} pattern="[A-Z]{3}" required={false} /></label></div>}<label>Note<textarea name="note" maxLength={2000} rows={3}/></label>{logError&&<p className="work-error" role="alert">{logError}</p>}<div className="form-actions"><button type="button" className="secondary-button" onClick={()=>setLogTask(null)}>Cancel</button><button className="primary-button" disabled={saving}>{saving?'Saving…':'Save log'}</button></div></form></div>}
  </section></main>;
}

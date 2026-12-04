import { Suspense } from "react";
import { connection } from "next/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import LogoutButton from "./logout-button";
import Link from "next/link";
const navigation = ["Overview", "My work", "Time & attendance", "Leave", "Team", "Reports"];

function Icon({ name }: { name: string }) {
  const paths: Record<string, string> = {
    grid: "M3 3h7v7H3z M14 3h7v7h-7z M14 14h7v7h-7z M3 14h7v7H3z",
    search: "M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16Zm10 2-4.4-4.4",
    bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4",
    plus: "M12 5v14M5 12h14",
    clock: "M12 8v5l3 2m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
    chevron: "m9 18 6-6-6-6",
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name] ?? paths.grid} /></svg>;
}

async function TodayLabel() {
  await connection();
  const today = new Intl.DateTimeFormat("en-IN", { weekday: "long", month: "long", day: "numeric", timeZone: "Asia/Kolkata" }).format(new Date()).toUpperCase();
  return <>{today}</>;
}

async function Workspace() {
  const cookieStore = await cookies();
  if (!cookieStore.has("workplace_access") && !cookieStore.has("workplace_refresh")) redirect("/login");
  return (
    <main className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#overview" aria-label="Workplace home"><span className="brand-mark">W</span><span>workplace<span className="brand-dot">.</span></span></a>
        <div className="workspace-label">WORKSPACE</div>
        <nav aria-label="Main navigation" className="nav-list">
          {navigation.map((item, i) => <a className={`nav-item ${i === 0 ? "active" : ""}`} href={i === 0 ? "#overview" : i === 1 ? "/my-work" : item === "Team" ? "/team" : item === "Time & attendance" ? "/attendance" : item === "Leave" ? "/leave" : `#${item.toLowerCase().replaceAll(" ", "-")}`} key={item}><span className="nav-icon"><Icon name={i === 0 ? "grid" : i === 1 ? "clock" : "chevron"} /></span><span>{item}</span>{item === "Team" && <span className="nav-lock">Admin</span>}</a>)}
        </nav>
        <div className="sidebar-bottom"><div className="help-card"><span className="help-icon">?</span><div><strong>Need a hand?</strong><span>Visit the help center</span></div><Icon name="chevron" /></div><div className="profile-button"><span className="avatar profile-glyph">◇</span><span className="profile-copy"><strong>Workspace account</strong><span>Account settings</span></span><LogoutButton /></div></div>
      </aside>

      <section className="main-panel" id="overview">
        <header className="topbar"><div className="breadcrumbs"><span>Workspace</span><Icon name="chevron" /><strong>Overview</strong></div><div className="top-actions"><button className="icon-button search-button" aria-label="Search"><Icon name="search" /><span>Search</span><kbd>⌘ K</kbd></button><button className="icon-button notification-button" aria-label="Notifications"><Icon name="bell" /></button><span className="top-divider" /><button className="avatar small-avatar profile-glyph" aria-label="Account">◇</button></div></header>
        <div className="content">
          <div className="heading-row"><div><div className="eyebrow"><Suspense fallback="TODAY"><TodayLabel /></Suspense></div><h1>Welcome<span className="heading-period">.</span></h1><p className="subtitle">Here’s what’s happening across your workspace today.</p></div><Link className="primary-button" href="/team"><Icon name="plus" /> Invite your team</Link></div>

          <section className="stats-grid" aria-label="Workspace summary">
            {[{label:"Team members",value:"—",note:"Invite your team to get started",tone:"violet",symbol:"♙"},{label:"Hours logged",value:"—",note:"Time entries will appear here",tone:"blue",symbol:"◷"},{label:"Work value",value:"—",note:"Entered work values will appear here",tone:"green",symbol:"↗"},{label:"Attendance",value:"—",note:"Check-ins will appear here",tone:"orange",symbol:"◉"}].map((stat)=><article className="stat-card" key={stat.label}><div className="stat-head"><span>{stat.label}</span><span className={`stat-icon ${stat.tone}`}>{stat.symbol}</span></div><div className="stat-value">{stat.value}</div><div className="stat-foot"><span className="stat-empty-dot" />{stat.note}</div></article>)}
          </section>

          <section className="overview-grid">
            <article className="panel activity-panel"><div className="panel-heading"><div><h2>Team activity</h2><p>A snapshot of work across your team</p></div><button className="period-button">This week <span>⌄</span></button></div><div className="empty-chart"><div className="chart-guides" aria-hidden="true"><span/><span/><span/><span/><span/></div><div className="chart-main"><div className="chart-lines" aria-hidden="true"><i/><i/><i/><i/><i/></div><div className="chart-empty-content"><span className="chart-empty-icon"><Icon name="grid" /></span><strong>No activity to show yet</strong><span>Team activity will appear here once work is logged.</span></div></div></div><div className="chart-legend"><span><i className="legend-dot hours-dot"/>Hours logged</span><span><i className="legend-dot value-dot"/>Work value</span><span className="currency-note">Values shown in INR</span></div></article>
            <article className="panel tasks-panel"><div className="panel-heading"><div><h2>Tasks overview</h2><p>Current task distribution</p></div><button className="more-button" aria-label="More options">•••</button></div><div className="task-empty"><div className="ring-wrap"><div className="ring"><div className="ring-inner"><strong>—</strong><span>tasks</span></div></div></div><strong>No task data to show</strong><span>Tasks will show here when your team<br/>starts adding their work.</span></div><div className="task-legend"><span><i className="task-dot todo"/>To-do</span><span><i className="task-dot progress"/>In progress</span><span><i className="task-dot complete"/>Completed</span></div></article>
          </section>

          <section className="panel team-panel"><div className="panel-heading"><div><h2>Team attendance</h2><p>Who’s working today</p></div><Link className="text-button" href="/attendance">View attendance <Icon name="chevron" /></Link></div><div className="attendance-empty"><span className="attendance-illustration">◷</span><div><strong>Attendance will appear here</strong><span>Invite people to your workspace to start tracking attendance.</span></div><Link className="secondary-button" href="/attendance">Open attendance <Icon name="chevron" /></Link></div></section>
          <footer className="page-footer"><span>All data is shown in Asia/Kolkata time</span><span>Workspace overview <span className="footer-sep">·</span> Updated just now</span></footer>
        </div>
      </section>
    </main>
  );
}

export default function Home() {
  return <Suspense fallback={<main className="auth-page"><div className="auth-card">Loading workspace…</div></main>}><Workspace /></Suspense>;
}

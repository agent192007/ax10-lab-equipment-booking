import { StrictMode, useEffect, useLayoutEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { policyPath, slotsPath, useResource, type DaySlots, type Equipment, type Policy } from './api';
import { Admin } from './Admin';
import { Student } from './Student';
import { fallbackZone, labDate } from './time';
import '@fontsource-variable/rethink-sans/wght.css';
import './styles.css';

type Theme = 'light' | 'dark';
const themeKey = 'ax10-theme';
const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');

function savedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(themeKey);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

function App() {
  const [role, setRole] = useState<'student' | 'admin'>('student');
  const [submitting, setSubmitting] = useState(false);
  const [knownZone, setKnownZone] = useState<string>();
  const [override, setOverride] = useState(savedTheme);
  const [darkDevice, setDarkDevice] = useState(systemTheme.matches);
  const theme = override ?? (darkDevice ? 'dark' : 'light');
  const catalog = useResource<Equipment[]>('/equipment');
  const policy = useResource<Policy>(policyPath);
  const firstEquipment = catalog.data?.[0];
  const zoneProbe = useResource<DaySlots>(role === 'admin' && !knownZone && firstEquipment
    ? slotsPath(firstEquipment.id, labDate(Date.now(), fallbackZone)) : null);
  const zone = knownZone ?? zoneProbe.data?.timeZone ?? fallbackZone;

  useLayoutEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => {
    const onChange = (event: MediaQueryListEvent) => setDarkDevice(event.matches);
    systemTheme.addEventListener('change', onChange);
    return () => systemTheme.removeEventListener('change', onChange);
  }, []);

  function switchTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setOverride(next);
    try { localStorage.setItem(themeKey, next); } catch { /* Theme still works for this visit. */ }
  }

  function changeRole(next: typeof role) {
    if (next === role) return;
    setRole(next);
    policy.refresh();
  }

  return (
    <div className="shell">
      <aside className="workspace-sidebar" aria-label="Workspace navigation">
        <a className="brand" href="#workspace"><span className="brand-mark">AX</span>AX10 Labs</a>
        <nav className="workspace-nav">
          <a className="nav-current" href="#workspace" aria-current="page"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4m8-4v4M4 10h16"/></svg>{role === 'student' ? 'Book equipment' : 'Requests'}</a>
          {role === 'admin' && <a href="#booking-settings"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4M5 5l3 3m8 8 3 3M5 19l3-3m8-8 3-3"/></svg>Booking settings</a>}
        </nav>
        <div className="sidebar-footer">AX10 · Lab workspace</div>
      </aside>
      <header className="app-header">
        <div className="header-brand"><span className="brand-mark">AX</span><strong>AX10 Labs</strong></div>
        <span className="breadcrumb">Workspace / {role === 'student' ? 'Book equipment' : 'Requests'}</span>
        <nav className="role-switch" aria-label="Demo view">
          <button type="button" aria-pressed={role === 'student'} disabled={submitting} onClick={() => changeRole('student')}>Student</button>
          <button type="button" aria-pressed={role === 'admin'} disabled={submitting} onClick={() => changeRole('admin')}>Admin</button>
        </nav>
        <button type="button" className="button theme-button" onClick={switchTheme}>
          <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {theme === 'dark' ? <><circle cx="10" cy="10" r="3.4" /><path d="M10 2.2v1.6m0 12.4v1.6M2.2 10h1.6m12.4 0h1.6M4.5 4.5l1.1 1.1m8.8 8.8 1.1 1.1m0-11-1.1 1.1m-8.8 8.8-1.1 1.1" /></>
              : <path d="M16.9 11.1A7 7 0 0 1 8.9 3a7.2 7.2 0 1 0 8 8.1Z" />}
          </svg>
          {theme === 'dark' ? 'Light mode' : 'Dark mode'}
        </button>
      </header>
      <main id="workspace">
        {role === 'student' ? <h1>Book lab equipment</h1> : <h1>Booking requests</h1>}
        <p className="page-description">{role === 'student' ? 'Select equipment and reserve your lab time.' : 'Review requests and manage equipment availability.'}</p>
        {catalog.loading && <p role="status">Loading equipment…</p>}
        {catalog.error && <div className="notice" role="alert">{catalog.error} <button className="button" onClick={catalog.refresh}>Retry</button></div>}
        {catalog.data && (role === 'student' ? (
          catalog.data.length > 0
            ? <Student equipment={catalog.data} zone={zone} onZone={setKnownZone} policy={policy} onSubmitting={setSubmitting} />
            : <p>No equipment is listed.</p>
        ) : <Admin equipment={catalog.data} zone={zone} policy={policy} />)}
      </main>
      <nav className="mobile-nav" aria-label="Workspace navigation"><a href="#workspace" aria-current="page">{role === 'student' ? 'Book equipment' : 'Requests'}</a>{role === 'admin' && <a href="#booking-settings">Booking settings</a>}</nav>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

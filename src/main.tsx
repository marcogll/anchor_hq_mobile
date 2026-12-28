import { useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { createClient, type Session } from '@supabase/supabase-js';
import { Updates, statusLabels, type Appointment } from './Updates';
import './styles.css';

type Organization = { id: string; name: string; timezone: string };

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const client = url && key ? createClient(url, key, {
  auth: { storageKey: 'anchoros-colaboradoras-session', detectSessionInUrl: false },
}) : null;

function dateKey(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  });
  return parts.format(date);
}

function addDays(day: string, count: number) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

function Login() {
  const [recover, setRecover] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client) return;
    const values = new FormData(event.currentTarget);
    const email = String(values.get('email')).trim();
    setBusy(true);
    setMessage('');
    try {
      if (recover) {
        const redirectTo = import.meta.env.VITE_PASSWORD_RESET_URL || 'https://booking.anchor23.mx/reset-password';
        const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
        if (error) throw error;
        setMessage('Si el correo está registrado, recibirás instrucciones para recuperar tu contraseña.');
      } else {
        const { error } = await client.auth.signInWithPassword({ email, password: String(values.get('password')) });
        if (error) setMessage('No se pudo iniciar sesión. Revisa tu correo y contraseña.');
      }
    } catch {
      setMessage('No se pudo completar la solicitud. Intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  }
  return <section className="login">
    <p className="brand">AnchorOS</p>
    <h1>{recover ? 'Recuperar contraseña' : 'Mi agenda'}</h1>
    <form onSubmit={submit}>
      <label>Correo electrónico<input name="email" type="email" autoComplete="username" required /></label>
      {!recover && <label>Contraseña<input name="password" type="password" autoComplete="current-password" required /></label>}
      {message && <p role="status">{message}</p>}
      {!client && <p role="alert">La conexión a AnchorOS aún no está configurada.</p>}
      <button className="primary" disabled={!client || busy}>{busy ? 'Un momento…' : recover ? 'Enviar instrucciones' : 'Iniciar sesión'}</button>
    </form>
    <button className="link" disabled={busy} onClick={() => { setRecover(!recover); setMessage(''); }}>
      {recover ? 'Volver al inicio de sesión' : 'Olvidé mi contraseña'}
    </button>
  </section>;
}

function Agenda({ organization }: { organization: Organization }) {
  const today = dateKey(new Date(), organization.timezone);
  const [selectedDay, setSelectedDay] = useState(today);
  const [result, setResult] = useState<{ month: string; rows: Appointment[] }>();
  const [error, setError] = useState(false);
  const [detail, setDetail] = useState('');
  const month = selectedDay.slice(0, 7) + '-01';
  const monthDate = new Date(month + 'T00:00:00Z');
  const nextMonthDate = new Date(monthDate);
  nextMonthDate.setUTCMonth(nextMonthDate.getUTCMonth() + 1);
  const nextMonth = nextMonthDate.toISOString().slice(0, 10);

  useEffect(() => {
    let current = true;
    let request = 0;
    async function load() {
      const sequence = ++request;
      try {
        const { data, error } = await client!.rpc('mobile_staff_agenda_details', {
          p_org: organization.id, p_start: month, p_end: nextMonth,
        });
        if (!current || sequence !== request) return;
        setError(Boolean(error));
        setResult({ month, rows: error ? [] : data as Appointment[] });
      } catch {
        if (!current || sequence !== request) return;
        setError(true);
        setResult({ month, rows: [] });
      }
    }
    void load();
    window.addEventListener('focus', load);
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 30_000);
    return () => {
      current = false;
      window.removeEventListener('focus', load);
      window.clearInterval(timer);
    };
  }, [organization.id, month, nextMonth]);

  const fullDay = new Intl.DateTimeFormat('es-MX', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const monthLabel = new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const rowsByDay = new Map<string, Appointment[]>();
  if (result?.month === month) {
    for (const row of result.rows) {
      const date = dateKey(new Date(row.starts_at), row.timezone);
      const existing = rowsByDay.get(date) ?? [];
      existing.push(row);
      rowsByDay.set(date, existing);
    }
  }
  const rows = rowsByDay.get(selectedDay) ?? [];
  const firstWeekday = (monthDate.getUTCDay() + 6) % 7;
  const monthLength = Number(addDays(nextMonth, -1).slice(-2));

  function selectDay(next: string) {
    setSelectedDay(next);
    setDetail('');
  }

  function changeMonth(offset: number) {
    const next = new Date(monthDate);
    next.setUTCMonth(next.getUTCMonth() + offset);
    selectDay(next.toISOString().slice(0, 10));
  }

  return <>
    <div className="navigation">
      <button aria-label="Mes anterior" onClick={() => changeMonth(-1)}>‹</button>
      <strong className="month-title" aria-live="polite">{monthLabel.format(monthDate)}</strong>
      <button aria-label="Mes siguiente" onClick={() => changeMonth(1)}>›</button>
    </div>
    <div className="month-grid" role="group" aria-label="Calendario mensual">
      {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((day) => <small key={day}>{day}</small>)}
      {Array.from({ length: firstWeekday }, (_, i) => <span key={i} aria-hidden="true" />)}
      {Array.from({ length: monthLength }, (_, index) => {
        const date = addDays(month, index);
        const count = rowsByDay.get(date)?.length ?? 0;
        return <button key={date} type="button" aria-pressed={date === selectedDay}
          aria-current={date === today ? 'date' : undefined}
          aria-label={fullDay.format(new Date(date)) + (count ? `, ${count} ${count === 1 ? 'cita' : 'citas'}` : '')}
          onClick={() => selectDay(date)}>
          <span>{index + 1}</span>{count > 0 && <span className="day-dot" aria-hidden="true" />}
        </button>;
      })}
    </div>
    <div className="navigation day-heading">
      <h2>{fullDay.format(new Date(selectedDay))}</h2>
      <button className="link" onClick={() => selectDay(today)}>Hoy</button>
    </div>
    {result?.month !== month ? <p role="status">Cargando citas…</p> :
      error ? <p role="alert">No se pudo cargar tu agenda.</p> :
      !rows.length ? <p className="empty">No tienes citas para este día.</p> :
      <ul className="appointments">{rows.map((row) => {
        const time = new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', timeZone: row.timezone });
        return <li key={row.id}>
          <button className="appointment" aria-expanded={detail === row.id}
            onClick={() => setDetail(detail === row.id ? '' : row.id)}>
            <span>{time.format(new Date(row.starts_at))}</span>
            <span className="appointment-summary">
              <strong>{row.client_name || 'Clienta'}</strong>
              <span>{row.services.join(' · ')}</span>
              <small>{statusLabels[row.status] ?? 'Estado actualizado'}</small>
            </span>
          </button>
          {detail === row.id && <p className="details">{row.branch} · hasta las {time.format(new Date(row.ends_at))}</p>}
        </li>;
      })}</ul>}
  </>;
}

function Staff({ session }: { session: Session }) {
  const [organizations, setOrganizations] = useState<Organization[]>();
  const [orgId, setOrgId] = useState('');
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<'agenda' | 'updates'>('agenda');
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data, error } = await client!.rpc('mobile_staff_organizations');
        if (error) throw error;
        if (!active) return;
        const rows = data as Organization[];
        setOrganizations(rows);
        setOrgId(rows[0]?.id ?? '');
      } catch {
        if (active) setError(true);
      }
    }
    void load();
    return () => { active = false; };
  }, [session.user.id, attempt]);

  const organization = organizations?.find((row) => row.id === orgId);
  return <>
    <header><p className="brand">AnchorOS</p><button className="link" onClick={async () => {
      const { error } = await client!.auth.signOut({ scope: 'local' });
      if (error) window.alert('No se pudo cerrar la sesión.');
    }}>Cerrar sesión</button></header>
    <h1>{view === 'agenda' ? 'Mi agenda' : 'Avisos'}</h1>
    {error ? <p role="alert">No se pudo verificar tu acceso. <button onClick={() => {
      setError(false);
      setAttempt(attempt + 1);
    }}>Reintentar</button></p> :
      !organizations ? <p role="status">Verificando acceso…</p> :
      !organization ? <p>Tu cuenta aún no está vinculada a un perfil activo de colaboradora.</p> :
      <>
        {organizations.length > 1
          ? <label>Organización<select value={orgId} onChange={(event) => setOrgId(event.target.value)}>
            {organizations.map((org) => <option value={org.id} key={org.id}>{org.name}</option>)}
          </select></label>
          : <p className="organization">{organization.name}</p>}
        <nav className="views" aria-label="Secciones">
          <button aria-pressed={view === 'agenda'} onClick={() => setView('agenda')}>Agenda</button>
          <button aria-pressed={view === 'updates'} onClick={() => setView('updates')}>Avisos</button>
        </nav>
        {view === 'agenda'
          ? <Agenda key={organization.id} organization={organization} />
          : <Updates key={organization.id} client={client!} orgId={organization.id} timezone={organization.timezone} />}
      </>}
  </>;
}

function App() {
  const [session, setSession] = useState<Session | null | undefined>(client ? undefined : null);
  useEffect(() => {
    if (!client) return;
    const { data } = client.auth.onAuthStateChange((_event, value) => setSession(value));
    return () => data.subscription.unsubscribe();
  }, []);
  return <main>{session === undefined ? <p role="status">Cargando sesión…</p> :
    session ? <Staff key={session.user.id} session={session} /> : <Login />}</main>;
}

createRoot(document.getElementById('root')!).render(<App />);

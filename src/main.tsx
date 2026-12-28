import { useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { createClient, type Session } from '@supabase/supabase-js';
import { Updates, type Appointment } from './Updates';
import { appointmentEntries, availabilityEntries, TeamCalendar, Timeline, type Availability, type Lane } from './Timeline';
import { DatePicker } from './CalendarControls';
import './styles.css';

type Organization = { id: string; name: string; timezone: string; personal: boolean; team: boolean };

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
  const [view, setView] = useState<'day' | 'three' | 'week' | 'month'>('three');
  const [result, setResult] = useState<{ range: string; rows: Appointment[]; availability: Availability[] }>();
  const [error, setError] = useState(false);
  const month = selectedDay.slice(0, 7) + '-01';
  const monthDate = new Date(month + 'T00:00:00Z');
  const nextMonthDate = new Date(monthDate);
  nextMonthDate.setUTCMonth(nextMonthDate.getUTCMonth() + 1);
  const nextMonth = nextMonthDate.toISOString().slice(0, 10);
  const span = view === 'day' ? 1 : view === 'three' ? 3 : 7;
  const start = view === 'month' ? month : selectedDay;
  const end = view === 'month' ? nextMonth : addDays(start, span);
  const range = start + '/' + end;

  useEffect(() => {
    let current = true;
    let request = 0;
    async function load() {
      const sequence = ++request;
      try {
        const [calendar, availability] = await Promise.all([
          client!.rpc('mobile_staff_calendar', { p_org: organization.id, p_start: start, p_end: end }),
          client!.rpc('mobile_calendar_availability', { p_org: organization.id, p_start: start, p_end: end }),
        ]);
        const error = Boolean(calendar.error || availability.error);
        if (!current || sequence !== request) return;
        setError(Boolean(error));
        setResult({ range, rows: error ? [] : calendar.data as Appointment[], availability: error ? [] : availability.data as Availability[] });
      } catch {
        if (!current || sequence !== request) return;
        setError(true);
        setResult({ range, rows: [], availability: [] });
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
  }, [organization.id, start, end, range]);

  const fullDay = new Intl.DateTimeFormat('es-MX', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const monthLabel = new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const blocksByDay = new Map<string, Lane['entries']>();
  if (result?.range === range) {
    const entries = [
      ...result.rows.flatMap(appointmentEntries),
      ...result.availability.flatMap((lane) => availabilityEntries(lane.blocks)),
    ];
    for (const entry of entries) {
      const date = dateKey(new Date(entry.starts_at), entry.timezone);
      const blocks = blocksByDay.get(date) ?? [];
      blocks.push(entry);
      blocksByDay.set(date, blocks);
    }
  }
  const firstWeekday = (monthDate.getUTCDay() + 6) % 7;
  const monthLength = Number(addDays(nextMonth, -1).slice(-2));

  function selectDay(next: string) {
    setSelectedDay(next);
  }

  function changeMonth(offset: number) {
    const next = new Date(monthDate);
    next.setUTCMonth(next.getUTCMonth() + offset);
    selectDay(next.toISOString().slice(0, 10));
  }

  function move(direction: number) {
    if (view === 'month') changeMonth(direction);
    else selectDay(addDays(selectedDay, direction * span));
  }

  const days = view === 'month' ? [selectedDay] : Array.from({ length: span }, (_, index) => addDays(start, index));
  const shortDay = new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const dateLabel = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const dateHeading = view === 'month' ? monthLabel.format(monthDate)
    : days.length === 1 ? dateLabel.format(new Date(start))
    : dateLabel.formatRange(new Date(start), new Date(days[days.length - 1]));

  return <>
    <div className="calendar-toolbar">
      <div className="navigation">
        <button aria-label="Período anterior" onClick={() => move(-1)}>‹</button>
        <DatePicker day={selectedDay} today={today} label={dateHeading} onSelect={selectDay} />
        <button aria-label="Período siguiente" onClick={() => move(1)}>›</button>
      </div>
      <div className="views calendar-views" role="group" aria-label="Vista de calendario">
        {([['day', 'Día'], ['three', '3 días'], ['week', 'Semana'], ['month', 'Mes']] as const).map(([mode, label]) =>
          <button key={mode} aria-pressed={view === mode} onClick={() => setView(mode)}>{label}</button>
        )}
      </div>
    </div>
    {view === 'month' && <div className="month-grid" role="group" aria-label="Calendario mensual">
      {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((day) => <small key={day}>{day}</small>)}
      {Array.from({ length: firstWeekday }, (_, i) => <span key={i} aria-hidden="true" />)}
      {Array.from({ length: monthLength }, (_, index) => {
        const date = addDays(month, index);
        const hasEvents = Boolean(blocksByDay.get(date)?.length);
        return <button key={date} type="button" aria-pressed={date === selectedDay}
          aria-current={date === today ? 'date' : undefined}
          aria-label={fullDay.format(new Date(date)) + (hasEvents ? ', con eventos' : '')}
          onClick={() => selectDay(date)}>
          <span>{index + 1}</span>{hasEvents && <span className="day-dot" aria-hidden="true" />}
        </button>;
      })}
    </div>}
    {result?.range !== range ? <p role="status">Cargando citas…</p> :
      error ? <p role="alert">No se pudo cargar tu agenda.</p> :
      <Timeline key={range + selectedDay} lanes={days.map((date) => ({
        id: date, name: shortDay.format(new Date(date)), entries: blocksByDay.get(date) ?? [],
      }))} />}
  </>;
}

const sectionPaths = {
  agenda: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2" /></>,
  team: <><circle cx="9" cy="8" r="3" /><path d="M3 20v-2a6 6 0 0 1 12 0v2m1-15a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 4v2" /></>,
  updates: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0" /></>,
};

function SectionIcon({ section }: { section: keyof typeof sectionPaths }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20"
    fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    {sectionPaths[section]}
  </svg>;
}

function Staff({ session }: { session: Session }) {
  const [organizations, setOrganizations] = useState<Organization[]>();
  const [orgId, setOrgId] = useState('');
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<'agenda' | 'updates' | 'team'>('agenda');
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data, error } = await client!.rpc('mobile_calendar_organizations');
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
  const section = organization && (view === 'team' ? organization.team : organization.personal)
    ? view : organization?.team ? 'team' : 'agenda';
  return <>
    <header className="app-header"><p className="brand">AnchorOS</p><button className="link" onClick={async () => {
      const { error } = await client!.auth.signOut({ scope: 'local' });
      if (error) window.alert('No se pudo cerrar la sesión.');
    }}>Cerrar sesión</button></header>
    <h1>{section === 'team' ? 'Agenda del equipo' : section === 'updates' ? 'Avisos' : 'Mi agenda'}</h1>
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
        <nav className="views section-tabs" aria-label="Secciones">
          {organization.personal && <button aria-pressed={section === 'agenda'} onClick={() => setView('agenda')}><SectionIcon section="agenda" />Mi agenda</button>}
          {organization.team && <button aria-pressed={section === 'team'} onClick={() => setView('team')}><SectionIcon section="team" />Equipo</button>}
          {organization.personal && <button aria-pressed={section === 'updates'} onClick={() => setView('updates')}><SectionIcon section="updates" />Avisos</button>}
        </nav>
        {section === 'team'
          ? <TeamCalendar key={organization.id} client={client!} orgId={organization.id} today={dateKey(new Date(), organization.timezone)} />
          : section === 'agenda'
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

import { useEffect, useState, type CSSProperties } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { statusLabels, type Appointment } from './Updates';
import { CalendarSheet, DatePicker, memberInitials, shiftDay } from './CalendarControls';

export type ScheduleBlock = {
  id: string; title: string; branch: string; timezone: string; starts_at: string; ends_at: string;
};
export type Availability = {
  id: string; name: string; color: string; branch: string | null; blocks: ScheduleBlock[];
};
type Entry = ScheduleBlock & { subtitle?: string; status: string };
export type Lane = { id: string; name: string; color?: string; entries: Entry[] };
type TeamMember = { id: string; appointments: Appointment[] };

export function appointmentEntries(appointment: Appointment): Entry[] {
  return appointment.blocks.map((block, index) => ({
    ...block,
    title: appointment.client_name || 'Clienta',
    subtitle: block.name,
    timezone: appointment.timezone,
    branch: appointment.branch,
    status: appointment.status,
    ends_at: block.ends_at ?? appointment.blocks[index + 1]?.starts_at ?? appointment.ends_at,
  }));
}

export function availabilityEntries(blocks: ScheduleBlock[]): Entry[] {
  return blocks.map((block) => ({ ...block, status: 'blocked' }));
}

function statusLabel(status: string) {
  return status === 'blocked' ? 'Horario bloqueado' : statusLabels[status] ?? 'Estado actualizado';
}

function timeFormat(timeZone: string) {
  return new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone });
}

function minutes(time: string) {
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
}

function hourLabel(hour: number) {
  return String(hour % 24).padStart(2, '0') + ':00';
}

export function Timeline({ lanes }: { lanes: Lane[] }) {
  const [selected, setSelected] = useState<string>();
  const [display, setDisplay] = useState<'grid' | 'list'>('grid');
  const positioned = lanes.map((lane) => {
    const entries = lane.entries.map((entry) => {
      const formatter = timeFormat(entry.timezone);
      const from = formatter.format(new Date(entry.starts_at));
      const start = minutes(from);
      const end = Math.min(1440, start + Math.max(1, (Date.parse(entry.ends_at) - Date.parse(entry.starts_at)) / 60000));
      return { ...entry, start, end, label: from + ' – ' + formatter.format(new Date(entry.ends_at)) };
    }).sort((a, b) => a.start - b.start || a.end - b.end);
    const laneEnds: number[] = [];
    return { ...lane, entries: entries.map((entry) => {
      let track = laneEnds.findIndex((end) => end <= entry.start);
      if (track === -1) track = laneEnds.length;
      laneEnds[track] = entry.end;
      return { ...entry, track };
    }), tracks: laneEnds.length || 1 };
  });
  const entries = positioned.flatMap((lane) => lane.entries);
  const first = Math.min(9, ...entries.map((entry) => Math.floor(entry.start / 60)));
  const last = Math.max(17, ...entries.map((entry) => Math.ceil(entry.end / 60)));
  const hours = Array.from({ length: Math.min(24, last) - first }, (_, index) => index + first);
  const current = entries.find((entry) => entry.id === selected);

  return <>
    <div className="timeline-tools">
      <p aria-live="polite">{entries.length === 0 ? 'Sin citas ni bloqueos' : 'Citas y bloqueos'}</p>
      <div className="display-switch" role="group" aria-label="Formato de agenda">
        <button aria-pressed={display === 'grid'} onClick={() => setDisplay('grid')}>Horario</button>
        <button aria-pressed={display === 'list'} onClick={() => setDisplay('list')}>Lista</button>
      </div>
    </div>
    {display === 'list' ? <div className="agenda-list">
      {positioned.map((lane) => <section key={lane.id} aria-label={lane.name}>
        <h2>{lane.name}</h2>
        {lane.entries.length ? <ul>{lane.entries.map((entry) => <li key={entry.id}>
          <button aria-haspopup="dialog" onClick={() => setSelected(entry.id)}>
            <span className="list-time">{entry.label}</span>
            <strong>{entry.title}</strong>
            {entry.subtitle && <span>{entry.subtitle}</span>}
            <small>{statusLabel(entry.status)}</small>
          </button>
        </li>)}</ul> : <p>Sin citas ni bloqueos</p>}
      </section>)}
    </div> : <div className="timeline-scroll" aria-label="Calendario por horario" tabIndex={0}>
      <div className="timeline" style={{ '--columns': lanes.length, '--hours': hours.length } as CSSProperties}>
        <div className="timeline-corner" aria-hidden="true" />
        {positioned.map((lane) => <h2 className="timeline-heading" key={lane.id}>
          {lane.color && <span className="staff-initials" aria-hidden="true"
            style={{ borderColor: /^#[0-9a-f]{6}$/i.test(lane.color) ? lane.color : undefined }}>
            {memberInitials(lane.name)}
          </span>}
          {lane.name}
        </h2>)}
        <div className="timeline-hours" aria-hidden="true">
          {hours.map((hour) => <div key={hour}>{hourLabel(hour)}</div>)}
        </div>
        {positioned.map((lane) => <section className="timeline-lane" key={lane.id} aria-label={lane.name}>
          {lane.entries.map((entry) => {
            const { start, end, label, track } = entry;
            const status = statusLabel(entry.status);
            return <button type="button" className="timeline-event" key={entry.id}
              data-status={entry.status}
              style={{
                top: `${(start - first * 60) / (hours.length * 60) * 100}%`,
                height: `${(end - start) / (hours.length * 60) * 100}%`,
                left: `${track / lane.tracks * 100}%`,
                width: `${100 / lane.tracks}%`,
              }}
              aria-label={[label, entry.title, entry.subtitle, status].filter(Boolean).join(', ')}
              aria-haspopup="dialog" onClick={() => setSelected(entry.id)}>
              <small>{label}</small><strong>{entry.title}</strong>{entry.subtitle && <span>{entry.subtitle}</span>}
              {end - start >= 50 && <small className="event-state">{status}</small>}
            </button>;
          })}
        </section>)}
      </div>
    </div>}
    {current && <CalendarSheet title={current.title} onClose={() => setSelected(undefined)}>
      <dl className="event-detail">
        <div><dt>Horario</dt><dd>{current.label}</dd></div>
        {current.subtitle && <div><dt>Servicio</dt><dd>{current.subtitle}</dd></div>}
        <div><dt>Sucursal</dt><dd>{current.branch}</dd></div>
        <div><dt>Estado</dt><dd>{statusLabel(current.status)}</dd></div>
      </dl>
    </CalendarSheet>}
  </>;
}

export function TeamCalendar({ client, orgId, today }: { client: SupabaseClient; orgId: string; today: string }) {
  const [day, setDay] = useState(today);
  const [result, setResult] = useState<{ day: string; members: TeamMember[]; roster: Availability[]; error: boolean }>();
  const [branch, setBranch] = useState('');
  const [selection, setSelection] = useState<string[] | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draftBranch, setDraftBranch] = useState('');
  const [draftSelection, setDraftSelection] = useState<string[] | null>(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    let active = true;
    let request = 0;
    async function load() {
      const id = ++request;
      const [calendar, availability] = await Promise.all([
        client.rpc('mobile_team_calendar', { p_org: orgId, p_day: day }),
        client.rpc('mobile_calendar_availability', { p_org: orgId, p_start: day, p_end: shiftDay(day, 1), p_team: true }),
      ]);
      const error = Boolean(calendar.error || availability.error);
      if (active && id === request) setResult({
        day, members: error ? [] : calendar.data as TeamMember[],
        roster: error ? [] : availability.data as Availability[], error,
      });
    }
    void load();
    window.addEventListener('focus', load);
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 30_000);
    return () => {
      active = false;
      window.removeEventListener('focus', load);
      window.clearInterval(timer);
    };
  }, [client, orgId, day]);

  const members = new Map((result?.day === day ? result.members : []).map((member) => [member.id, member.appointments]));
  const roster = result?.day === day ? result.roster : [];
  const branches = [...new Set(roster.flatMap((member) => [
    ...(member.branch ? [member.branch] : []),
    ...(members.get(member.id) ?? []).map((appointment) => appointment.branch),
    ...member.blocks.map((block) => block.branch),
  ]))].sort();
  const filter = branches.includes(branch) ? branch : '';
  const lanesForBranch = (location: string) => roster.filter((member) =>
    !location || member.branch === location ||
      (members.get(member.id) ?? []).some((appointment) => appointment.branch === location) ||
      member.blocks.some((block) => block.branch === location));
  const matching = lanesForBranch(draftBranch).filter((member) =>
    member.name.toLocaleLowerCase('es-MX').normalize('NFD').replace(/\p{M}/gu, '')
      .includes(search.trim().toLocaleLowerCase('es-MX').normalize('NFD').replace(/\p{M}/gu, '')));
  const lanes = lanesForBranch(filter).filter((member) => selection === null || selection.includes(member.id)).map((member) => ({
    id: member.id, name: member.name, color: member.color,
    entries: [
      ...(members.get(member.id) ?? []).flatMap(appointmentEntries),
      ...availabilityEntries(member.blocks),
    ].filter((entry) => !filter || entry.branch === filter),
  }));
  const heading = new Intl.DateTimeFormat('es-MX', {
    weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC',
  }).format(new Date(day));

  function openFilters() {
    setDraftBranch(filter);
    setDraftSelection(selection);
    setSearch('');
    setFiltersOpen(true);
  }

  return <>
    <div className="calendar-toolbar team-toolbar">
      <div className="navigation">
        <button aria-label="Día anterior" onClick={() => setDay(shiftDay(day, -1))}>‹</button>
        <DatePicker day={day} today={today} label={heading} onSelect={setDay} />
        <button aria-label="Día siguiente" onClick={() => setDay(shiftDay(day, 1))}>›</button>
      </div>
      <button className="filter-trigger" aria-haspopup="dialog" onClick={openFilters}>
        Filtros{(selection !== null || filter) && <span className="filter-dot" aria-label="Activos" />}
      </button>
    </div>
    {filtersOpen && <CalendarSheet title="Filtrar equipo" onClose={() => setFiltersOpen(false)} footer={<>
      <button onClick={() => { setDraftBranch(''); setDraftSelection(null); setSearch(''); }}>Restablecer</button>
      <button className="primary" onClick={() => {
        setBranch(draftBranch);
        setSelection(draftSelection);
        setFiltersOpen(false);
      }}>Aplicar</button>
    </>}>
      <label>Sucursal<select value={draftBranch} onChange={(event) => {
        setDraftBranch(event.target.value);
        setDraftSelection(null);
      }}>
        <option value="">Todas las sucursales</option>
        {branches.map((name) => <option key={name}>{name}</option>)}
      </select></label>
      <label>Buscar colaboradora<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <div className="filter-list">
        <label className="person-option"><input type="checkbox" checked={draftSelection === null}
          onChange={(event) => setDraftSelection(event.target.checked ? null : [])} /> Todo el equipo</label>
        {matching.map((member) => <label className="person-option" key={member.id}>
          <input type="checkbox" checked={draftSelection === null || draftSelection.includes(member.id)}
            onChange={(event) => {
              const ids = draftSelection ?? lanesForBranch(draftBranch).map((person) => person.id);
              setDraftSelection(event.target.checked ? [...ids, member.id] : ids.filter((id) => id !== member.id));
            }} />
          <span className="staff-initials" aria-hidden="true">{memberInitials(member.name)}</span>
          <span>{member.name}</span>
        </label>)}
        {!matching.length && <p role="status">No se encontraron colaboradoras.</p>}
      </div>
    </CalendarSheet>}
    {result?.day !== day ? <p role="status">Cargando citas del equipo…</p>
      : result.error ? <p role="alert">No se pudo cargar el calendario del equipo.</p>
      : selection !== null && !lanes.length ? <p className="empty">No hay colaboradoras seleccionadas.</p>
      : <Timeline key={day + filter} lanes={lanes.length ? lanes : [{ id: day, name: 'Equipo', entries: [] }]} />}
  </>;
}

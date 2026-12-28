import { useEffect, useState, type CSSProperties } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { statusLabels, type Appointment } from './Updates';

type CalendarBlock = Appointment['blocks'][number];
type Entry = { appointment: Appointment; block: CalendarBlock };
export type Lane = { id: string; name: string; color?: string; entries: Entry[] };
type TeamMember = { id: string; name: string; color: string; appointments: Appointment[] };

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
  const [selected, setSelected] = useState<Entry>();
  const positioned = lanes.map((lane) => {
    const entries = lane.entries.map((entry) => {
      const { appointment, block } = entry;
      const formatter = timeFormat(appointment.timezone);
      const next = appointment.blocks[appointment.blocks.indexOf(block) + 1];
      const endTime = block.ends_at ?? next?.starts_at ?? appointment.ends_at;
      const start = minutes(formatter.format(new Date(block.starts_at)));
      const end = Math.min(1440, start + Math.max(1, (Date.parse(endTime) - Date.parse(block.starts_at)) / 60000));
      return { ...entry, start, end, label: formatter.format(new Date(block.starts_at)) + ' – ' + formatter.format(new Date(endTime)) };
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
  const first = entries.length ? Math.min(...entries.map((entry) => Math.floor(entry.start / 60))) : 9;
  const last = entries.length ? Math.max(first + 3, ...entries.map((entry) => Math.ceil(entry.end / 60))) : 17;
  const hours = Array.from({ length: Math.min(24, last) - first }, (_, index) => index + first);
  const current = entries.find((entry) => entry.block.id === selected?.block.id);
  if (!lanes.length || !entries.length) return <p className="empty">No hay citas para este período.</p>;

  return <>
    <div className="timeline-scroll" aria-label="Calendario por horario" tabIndex={0}>
      <div className="timeline" style={{ '--columns': lanes.length, '--hours': hours.length } as CSSProperties}>
        <div className="timeline-corner" aria-hidden="true" />
        {positioned.map((lane) => <h2 className="timeline-heading" key={lane.id}>
          {lane.color && /^#[0-9a-f]{6}$/i.test(lane.color) &&
            <span className="staff-dot" style={{ backgroundColor: lane.color }} />}
          {lane.name}
        </h2>)}
        <div className="timeline-hours" aria-hidden="true">
          {hours.map((hour) => <div key={hour}>{hourLabel(hour)}</div>)}
        </div>
        {positioned.map((lane) => <section className="timeline-lane" key={lane.id} aria-label={lane.name}>
          {lane.entries.map((entry) => {
            const { appointment, block, start, end, label, track } = entry;
            const status = statusLabels[appointment.status] ?? 'Estado actualizado';
            return <button type="button" className="timeline-event" key={block.id}
              data-status={appointment.status}
              style={{
                top: `${(start - first * 60) / (hours.length * 60) * 100}%`,
                height: `${(end - start) / (hours.length * 60) * 100}%`,
                left: `${track / lane.tracks * 100}%`,
                width: `${100 / lane.tracks}%`,
              }}
              aria-label={`${label}, ${appointment.client_name || 'Clienta'}, ${block.name}, ${status}`}
              onClick={() => setSelected(entry)}>
              <small>{label}</small><strong>{appointment.client_name || 'Clienta'}</strong><span>{block.name}</span>
            </button>;
          })}
        </section>)}
      </div>
    </div>
    {current && <section className="timeline-detail" aria-label="Detalle de la cita" aria-live="polite">
      <button className="link" onClick={() => setSelected(undefined)}>Cerrar detalle</button>
      <strong>{current.appointment.client_name || 'Clienta'}</strong>
      <span>{current.label} · {current.block.name}</span>
      <span>{current.appointment.branch} · {statusLabels[current.appointment.status] ?? 'Estado actualizado'}</span>
    </section>}
  </>;
}

function shiftDay(day: string, days: number) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function TeamCalendar({ client, orgId, today }: { client: SupabaseClient; orgId: string; today: string }) {
  const [day, setDay] = useState(today);
  const [result, setResult] = useState<{ day: string; members: TeamMember[]; error: boolean }>();
  const [branch, setBranch] = useState('');

  useEffect(() => {
    let active = true;
    let request = 0;
    async function load() {
      const id = ++request;
      const { data, error } = await client.rpc('mobile_team_calendar', { p_org: orgId, p_day: day });
      if (active && id === request) setResult({ day, members: error ? [] : data as TeamMember[], error: Boolean(error) });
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

  const members = result?.day === day ? result.members : [];
  const branches = [...new Set(members.flatMap((member) => member.appointments.map((appointment) => appointment.branch)))].sort();
  const filter = branches.includes(branch) ? branch : '';
  const lanes = members.map((member) => ({
    id: member.id, name: member.name, color: member.color,
    entries: member.appointments.filter((appointment) => !filter || appointment.branch === filter)
      .flatMap((appointment) => appointment.blocks.map((block) => ({ appointment, block }))),
  })).filter((lane) => lane.entries.length);
  return <>
    <div className="calendar-toolbar">
      <div className="navigation">
        <button aria-label="Día anterior" onClick={() => setDay(shiftDay(day, -1))}>‹</button>
        <input type="date" aria-label="Fecha del equipo" value={day} onChange={(event) => { if (event.target.value) setDay(event.target.value); }} />
        <button aria-label="Día siguiente" onClick={() => setDay(shiftDay(day, 1))}>›</button>
        <button onClick={() => setDay(today)}>Hoy</button>
      </div>
      {branches.length > 1 && <label>Sucursal<select value={filter} onChange={(event) => setBranch(event.target.value)}>
        <option value="">Todas</option>
        {branches.map((name) => <option key={name}>{name}</option>)}
      </select></label>}
    </div>
    {result?.day !== day ? <p role="status">Cargando citas del equipo…</p>
      : result.error ? <p role="alert">No se pudo cargar el calendario del equipo.</p>
      : <Timeline key={day + filter} lanes={lanes} />}
  </>;
}

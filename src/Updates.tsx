import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

export type Appointment = {
  id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  services: string[];
  blocks: { id: string; name: string; starts_at: string; ends_at?: string }[];
  client_name: string | null;
  branch: string;
  timezone: string;
};

type Update = {
  id: string;
  appointment_id: string;
  kind: 'assigned' | 'unassigned' | 'rescheduled' | 'status' | 'updated';
  created_at: string;
  read_at: string | null;
};

const titles: Record<Update['kind'], string> = {
  assigned: 'Te asignaron una cita',
  unassigned: 'Una cita salió de tu agenda',
  rescheduled: 'Cambió el horario de una cita',
  status: 'Cambió el estado de una cita',
  updated: 'Se actualizó una cita',
};

export const statusLabels: Record<string, string> = {
  pending_deposit: 'Anticipo pendiente', deposit_paid: 'Anticipo pagado',
  confirmed: 'Confirmada', checked_in: 'Llegó', in_service: 'En servicio',
  completed: 'Completada', cancelled: 'Cancelada', no_show: 'No asistió',
};

export function Updates({ client, orgId, timezone }: {
  client: SupabaseClient;
  orgId: string;
  timezone: string;
}) {
  const [rows, setRows] = useState<Update[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState(false);
  const [selected, setSelected] = useState<{ id: string; appointment: Appointment | null }>();
  const [opening, setOpening] = useState<string>();
  const [openError, setOpenError] = useState('');
  const format = new Intl.DateTimeFormat('es-MX', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: timezone,
  });

  useEffect(() => {
    let active = true;
    let sequence = 0;
    async function load() {
      const request = ++sequence;
      const { data, error } = await client.rpc('mobile_staff_updates', { p_org: orgId });
      if (!active || request !== sequence) return;
      setListError(Boolean(error));
      if (!error) setRows(data as Update[]);
      setLoading(false);
    }
    void load();
    window.addEventListener('focus', load);
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 30_000);
    return () => {
      active = false;
      window.removeEventListener('focus', load);
      window.clearInterval(timer);
    };
  }, [client, orgId]);

  async function open(update: Update) {
    if (opening) return;
    setOpening(update.id);
    setOpenError('');
    setSelected(undefined);
    try {
      const { data, error } = await client.rpc('mobile_staff_calendar', {
        p_org: orgId, p_appointment: update.appointment_id,
      }).maybeSingle<Appointment>();
      if (error) throw error;
      setSelected({ id: update.id, appointment: data });
      if (!update.read_at) {
        const { error: readError } = await client.rpc('mobile_staff_read_update', {
          p_org: orgId, p_id: update.id,
        });
        if (readError) {
          setOpenError('Se abrió el aviso, pero no se pudo marcar como leído.');
        } else {
          setRows((current) => current.map((row) => row.id === update.id
            ? { ...row, read_at: new Date().toISOString() } : row));
        }
      }
    } catch {
      setOpenError('No se pudo abrir el aviso. Intenta de nuevo.');
    } finally {
      setOpening(undefined);
    }
  }

  return <section aria-label="Avisos de citas">
    {loading && <p role="status">Cargando avisos…</p>}
    {listError && <p role="alert">No se pudieron actualizar los avisos.</p>}
    {openError && <p role="alert">{openError}</p>}
    {!loading && !listError && rows.length === 0 && <p className="empty">Aún no tienes avisos.</p>}
    <ul className="appointments">
      {rows.map((update) => {
        const detail = selected?.id === update.id ? selected : undefined;
        return <li key={update.id}>
          <button className="update" disabled={Boolean(opening)} aria-expanded={Boolean(detail)}
            onClick={() => detail ? setSelected(undefined) : void open(update)}>
            <strong>{titles[update.kind]}</strong>
            <small>{format.format(new Date(update.created_at))}{update.read_at ? '' : ' · Sin leer'}</small>
          </button>
          {opening === update.id && <p className="details" role="status">Cargando cita…</p>}
          {detail && <p className="details">{detail.appointment
            ? <>{detail.appointment.client_name || 'Clienta'} · {detail.appointment.branch}<br />
              {detail.appointment.services.join(' · ')}<br />
              {format.format(new Date(detail.appointment.starts_at))} · {statusLabels[detail.appointment.status] ?? 'Estado actualizado'}</>
            : 'Esta cita ya no está disponible en tu agenda.'}</p>}
        </li>;
      })}
    </ul>
  </section>;
}

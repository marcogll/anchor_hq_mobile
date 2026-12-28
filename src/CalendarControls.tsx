import { useEffect, useRef, useState, type ReactNode } from 'react';

export function shiftDay(day: string, count: number) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

function monthOffset(day: string, offset: number) {
  const date = new Date(day.slice(0, 7) + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 10);
}

export function CalendarSheet({ title, onClose, children, footer }: {
  title: string; onClose: () => void; children: ReactNode; footer?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const panel = dialog.current;
    const trigger = document.activeElement;
    panel?.showModal();
    return () => {
      panel?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  return <dialog className="calendar-sheet" ref={dialog} aria-label={title}
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="sheet-frame">
      <header className="sheet-header">
        <h2>{title}</h2>
        <button type="button" onClick={onClose} aria-label="Cerrar panel">×</button>
      </header>
      <div className="sheet-body">{children}</div>
      {footer && <footer className="sheet-actions">{footer}</footer>}
    </div>
  </dialog>;
}

export function DatePicker({ day, today, label, onSelect }: {
  day: string; today: string; label: string; onSelect: (date: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [firstMonth, setFirstMonth] = useState(day);
  const title = new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const fullDate = new Intl.DateTimeFormat('es-MX', { dateStyle: 'full', timeZone: 'UTC' });

  function choose(date: string) {
    onSelect(date);
    setOpen(false);
  }

  return <>
    <button type="button" className="date-trigger" aria-haspopup="dialog" aria-expanded={open}
      onClick={() => { setFirstMonth(monthOffset(day, 0)); setOpen(true); }}>
      {label}<span aria-hidden="true">⌄</span>
    </button>
    {open && <CalendarSheet title="Elegir fecha" onClose={() => setOpen(false)}>
      <div className="date-shortcuts">
        <button onClick={() => choose(today)}>Hoy</button>
        <button onClick={() => choose(shiftDay(today, 7))}>En 1 semana</button>
        <button onClick={() => choose(shiftDay(today, 14))}>En 2 semanas</button>
        <button onClick={() => choose(shiftDay(today, 21))}>En 3 semanas</button>
      </div>
      <div className="date-month-nav">
        <button onClick={() => setFirstMonth(monthOffset(firstMonth, -1))}>‹ Mes anterior</button>
        <button onClick={() => setFirstMonth(monthOffset(firstMonth, 1))}>Mes siguiente ›</button>
      </div>
      {[monthOffset(firstMonth, 0), monthOffset(firstMonth, 1)].map((month) => {
        const first = (new Date(month).getUTCDay() + 6) % 7;
        const days = Number(shiftDay(monthOffset(month, 1), -1).slice(-2));
        const heading = title.format(new Date(month));
        return <section className="sheet-month" key={month} aria-label={heading}>
          <h3>{heading}</h3>
          <div className="month-grid">
            {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((weekday) => <small key={weekday}>{weekday}</small>)}
            {Array.from({ length: first }, (_, index) => <span key={index} aria-hidden="true" />)}
            {Array.from({ length: days }, (_, index) => {
              const date = shiftDay(month, index);
              return <button key={date} aria-label={fullDate.format(new Date(date))}
                aria-current={date === today ? 'date' : undefined} aria-pressed={date === day}
                onClick={() => choose(date)}>{index + 1}</button>;
            })}
          </div>
        </section>;
      })}
    </CalendarSheet>}
  </>;
}

export function memberInitials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toLocaleUpperCase('es-MX') ?? '').join('');
}

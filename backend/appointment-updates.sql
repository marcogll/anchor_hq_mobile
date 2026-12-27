begin;

create table if not exists public.mobile_staff_appointment_updates (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  appointment_id uuid not null,
  kind text not null check (kind in ('assigned', 'unassigned', 'rescheduled', 'status', 'updated')),
  created_at timestamptz not null default clock_timestamp(),
  read_at timestamptz
);

create index if not exists mobile_staff_updates_recipient
  on public.mobile_staff_appointment_updates (recipient_id, organization_id, id desc);

alter table public.mobile_staff_appointment_updates enable row level security;
revoke all on public.mobile_staff_appointment_updates from public, anon, authenticated;

create or replace function public.mobile_capture_appointment_update()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  event_kind text;
begin
  if tg_op <> 'INSERT' then
    if old.status <> 'draft' and (
      tg_op = 'DELETE' or new.status = 'draft'
      or old.staff_id is distinct from new.staff_id
      or old.organization_id is distinct from new.organization_id
    ) then
      insert into public.mobile_staff_appointment_updates
        (organization_id, recipient_id, appointment_id, kind)
      select old.organization_id, s.profile_id, old.id, 'unassigned'
      from public.staff s
      where s.id = old.staff_id and s.organization_id = old.organization_id
        and s.is_active and s.archived_at is null
        and public.actor_can_access_org(s.profile_id, old.organization_id);
    end if;
    if tg_op = 'DELETE' then
      return old;
    end if;
  end if;

  if new.staff_id is null or new.status = 'draft' then
    return new;
  end if;

  if tg_op = 'INSERT' or old.status = 'draft'
    or old.staff_id is distinct from new.staff_id
    or old.organization_id is distinct from new.organization_id then
    event_kind := 'assigned';
  elsif old.starts_at is distinct from new.starts_at or old.ends_at is distinct from new.ends_at then
    event_kind := 'rescheduled';
  elsif old.status is distinct from new.status then
    event_kind := 'status';
  elsif old.service_id is distinct from new.service_id or old.branch_id is distinct from new.branch_id then
    event_kind := 'updated';
  else
    return new;
  end if;

  insert into public.mobile_staff_appointment_updates
    (organization_id, recipient_id, appointment_id, kind)
  select new.organization_id, s.profile_id, new.id, event_kind
  from public.staff s
  where s.id = new.staff_id and s.organization_id = new.organization_id
    and s.is_active and s.archived_at is null
    and public.actor_can_access_org(s.profile_id, new.organization_id);

  return new;
end;
$$;

revoke all on function public.mobile_capture_appointment_update() from public, anon, authenticated;

drop trigger if exists mobile_appointment_updates on public.appointments;
create trigger mobile_appointment_updates
after insert or update of staff_id, organization_id, starts_at, ends_at, status, service_id, branch_id or delete
on public.appointments for each row execute function public.mobile_capture_appointment_update();

create or replace function public.mobile_staff_updates(p_org uuid)
returns table (id text, appointment_id uuid, kind text, created_at timestamptz, read_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select n.id::text, n.appointment_id, n.kind, n.created_at, n.read_at
  from public.mobile_staff_appointment_updates n
  join public.mobile_staff_organizations() o on o.id = n.organization_id
  where n.organization_id = p_org and n.recipient_id = auth.uid()
  order by n.id desc
  limit 50;
$$;

create or replace function public.mobile_staff_read_update(p_org uuid, p_id bigint)
returns void
language sql security definer
set search_path = ''
as $$
  update public.mobile_staff_appointment_updates n
  set read_at = now()
  where n.id = p_id and n.organization_id = p_org
    and n.recipient_id = auth.uid() and n.read_at is null
    and exists (select from public.mobile_staff_organizations() o where o.id = p_org);
$$;

create or replace function public.mobile_staff_update_appointment(p_org uuid, p_id uuid)
returns table (
  id uuid, starts_at timestamptz, ends_at timestamptz, status text,
  service text, branch text, timezone text
)
language sql stable security definer
set search_path = ''
as $$
  select a.id, a.starts_at, a.ends_at, a.status::text, sv.name, b.name, o.timezone
  from public.mobile_staff_organizations() o
  join public.staff s on s.organization_id = o.id and s.profile_id = auth.uid()
    and s.is_active and s.archived_at is null
  join public.appointments a on a.organization_id = o.id and a.staff_id = s.id
  join public.services sv on sv.id = a.service_id and sv.organization_id = o.id
  join public.branches b on b.id = a.branch_id and b.organization_id = o.id
  where o.id = p_org and a.id = p_id and a.status <> 'draft';
$$;

revoke all on function public.mobile_staff_updates(uuid) from public, anon, authenticated;
revoke all on function public.mobile_staff_read_update(uuid, bigint) from public, anon, authenticated;
revoke all on function public.mobile_staff_update_appointment(uuid, uuid) from public, anon, authenticated;
grant execute on function public.mobile_staff_updates(uuid) to authenticated;
grant execute on function public.mobile_staff_read_update(uuid, bigint) to authenticated;
grant execute on function public.mobile_staff_update_appointment(uuid, uuid) to authenticated;

commit;

begin;

create or replace function public.mobile_staff_agenda_details(
  p_org uuid, p_start date default null, p_end date default null, p_appointment uuid default null
)
returns table (
  id uuid, starts_at timestamptz, ends_at timestamptz, status text,
  services text[], client_name text, branch text, timezone text
)
language sql stable security definer
set search_path = ''
as $$
  select a.id, a.starts_at, a.ends_at, a.status::text,
    coalesce(items.names, array[sv.name::text]), c.full_name, b.name, o.timezone
  from public.mobile_staff_organizations() o
  join public.staff s on s.organization_id = o.id and s.profile_id = auth.uid()
    and s.is_active and s.archived_at is null
  join public.appointments a on a.organization_id = o.id and a.staff_id = s.id
  join public.services sv on sv.id = a.service_id and sv.organization_id = o.id
  join public.branches b on b.id = a.branch_id and b.organization_id = o.id
  left join public.clients c on c.id = a.client_id and c.organization_id = o.id
  left join lateral (
    select array_agg(item_service.name::text order by ai.position, ai.id) as names
    from public.appointment_items ai
    join public.services item_service on item_service.id = ai.service_id
      and item_service.organization_id = o.id
    where ai.appointment_id = a.id and ai.organization_id = o.id
  ) items on true
  where o.id = p_org and a.status <> 'draft'
    and (
      (p_appointment is not null and a.id = p_appointment)
      or (p_appointment is null and p_end - p_start between 1 and 31
        and a.starts_at >= (p_start::timestamp at time zone o.timezone)
        and a.starts_at < (p_end::timestamp at time zone o.timezone))
    )
  order by a.starts_at, a.id;
$$;

revoke all on function public.mobile_staff_agenda_details(uuid, date, date, uuid) from public, anon, authenticated;
grant execute on function public.mobile_staff_agenda_details(uuid, date, date, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;

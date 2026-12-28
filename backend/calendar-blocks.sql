begin;

create or replace function public.mobile_staff_calendar(
  p_org uuid, p_start date default null, p_end date default null, p_appointment uuid default null
)
returns table (
  id uuid, starts_at timestamptz, ends_at timestamptz, status text,
  services text[], client_name text, branch text, timezone text, blocks jsonb
)
language sql stable security definer
set search_path = ''
as $$
  select a.id, a.starts_at, a.ends_at, a.status, a.services, a.client_name, a.branch, a.timezone,
    coalesce(schedule.blocks, jsonb_build_array(jsonb_build_object(
      'id', a.id, 'name', array_to_string(a.services, ' · '), 'starts_at', a.starts_at
    )))
  from public.mobile_staff_agenda_details(p_org, p_start, p_end, p_appointment) a
  left join lateral (
    select jsonb_agg(jsonb_build_object(
      'id', item.id, 'name', item.name,
      'starts_at', a.starts_at + make_interval(mins => item.offset_minutes::integer)
    ) order by item.position, item.id) as blocks
    from (
      select ai.id, sv.name, ai.position,
        coalesce(sum(ai.duration_minutes + ai.preparation_minutes) over (
          order by ai.position, ai.id rows between unbounded preceding and 1 preceding
        ), 0) as offset_minutes
      from public.appointment_items ai
      join public.services sv on sv.id = ai.service_id and sv.organization_id = p_org
      where ai.appointment_id = a.id and ai.organization_id = p_org
        and ai.duration_minutes + ai.preparation_minutes > 0
    ) item
  ) schedule on true;
$$;

revoke all on function public.mobile_staff_calendar(uuid, date, date, uuid) from public, anon, authenticated;
grant execute on function public.mobile_staff_calendar(uuid, date, date, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;

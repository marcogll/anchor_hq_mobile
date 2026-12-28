begin;

create or replace function public.mobile_calendar_organizations()
returns table (id uuid, name text, timezone text, personal boolean, team boolean)
language sql stable security definer
set search_path = ''
as $$
  select o.id, o.name, o.timezone, own.id is not null, m.role in ('owner', 'admin', 'manager')
  from public.organization_memberships m
  join public.organizations o on o.id = m.organization_id
  left join public.mobile_staff_organizations() own on own.id = o.id
  where m.profile_id = auth.uid()
    and public.actor_can_access_org(auth.uid(), o.id)
    and m.status = 'active'
    and (own.id is not null or m.role in ('owner', 'admin', 'manager'))
  order by o.name, o.id;
$$;

create or replace function public.mobile_team_calendar(p_org uuid, p_day date)
returns table (id uuid, name text, color text, appointments jsonb)
language sql stable security definer
set search_path = ''
as $$
  select s.id, staff_profile.full_name, s.calendar_color,
    jsonb_agg(jsonb_build_object(
      'id', a.id, 'starts_at', a.starts_at, 'ends_at', a.ends_at, 'status', a.status,
      'client_name', c.full_name, 'branch', b.name, 'timezone', o.timezone,
      'blocks', coalesce(items.blocks, jsonb_build_array(jsonb_build_object(
        'id', a.id, 'name', sv.name, 'starts_at', a.starts_at, 'ends_at', a.ends_at
      )))
    ) order by a.starts_at, a.id)
  from public.mobile_calendar_organizations() o
  join public.appointments a on a.organization_id = o.id
    and a.starts_at >= (p_day::timestamp at time zone o.timezone)
    and a.starts_at < ((p_day + 1)::timestamp at time zone o.timezone)
    and a.status <> 'draft'
  join public.staff s on s.id = a.staff_id and s.organization_id = o.id
    and s.is_active and s.archived_at is null
  join public.profiles staff_profile on staff_profile.id = s.profile_id
    and staff_profile.is_active is distinct from false
  join public.services sv on sv.id = a.service_id and sv.organization_id = o.id
  join public.branches b on b.id = a.branch_id and b.organization_id = o.id
  left join public.clients c on c.id = a.client_id and c.organization_id = o.id
  left join lateral (
    select jsonb_agg(jsonb_build_object(
      'id', item.id, 'name', item.name,
      'starts_at', a.starts_at + make_interval(mins => item.offset_minutes::integer),
      'ends_at', a.starts_at + make_interval(mins => (item.offset_minutes + item.duration)::integer)
    ) order by item.position, item.id) as blocks
    from (
      select ai.id, item_service.name, ai.position,
        ai.duration_minutes + ai.preparation_minutes as duration,
        coalesce(sum(ai.duration_minutes + ai.preparation_minutes) over (
          order by ai.position, ai.id rows between unbounded preceding and 1 preceding
        ), 0) as offset_minutes
      from public.appointment_items ai
      join public.services item_service on item_service.id = ai.service_id
        and item_service.organization_id = o.id
      where ai.appointment_id = a.id and ai.organization_id = o.id
        and ai.duration_minutes + ai.preparation_minutes > 0
    ) item
  ) items on true
  where o.id = p_org and o.team
  group by s.id, staff_profile.full_name, s.calendar_color
  order by staff_profile.full_name, s.id;
$$;

revoke all on function public.mobile_calendar_organizations() from public, anon, authenticated;
revoke all on function public.mobile_team_calendar(uuid, date) from public, anon, authenticated;
grant execute on function public.mobile_calendar_organizations() to authenticated;
grant execute on function public.mobile_team_calendar(uuid, date) to authenticated;

notify pgrst, 'reload schema';
commit;

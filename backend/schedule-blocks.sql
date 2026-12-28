begin;

create or replace function public.mobile_calendar_availability(
  p_org uuid, p_start date, p_end date, p_team boolean default false
)
returns table (id uuid, name text, color text, branch text, blocks jsonb)
language sql stable security definer
set search_path = ''
as $$
  select s.id, p.full_name, s.calendar_color, home.name, coalesce(schedule.blocks, '[]'::jsonb)
  from public.mobile_calendar_organizations() o
  join public.staff s on s.organization_id = o.id and s.is_active and s.archived_at is null
  join public.profiles p on p.id = s.profile_id and p.is_active is distinct from false
  left join public.branches home on home.id = s.branch_id and home.organization_id = o.id
  left join lateral (
    select jsonb_agg(jsonb_build_object(
      'id', b.id::text || ':' || d.day::date::text,
      'title', b.title,
      'branch', location.name,
      'timezone', o.timezone,
      'starts_at', greatest(b.starts_at, d.day at time zone o.timezone),
      'ends_at', least(b.ends_at, (d.day + interval '1 day') at time zone o.timezone)
    ) order by d.day, b.starts_at, b.id) as blocks
    from public.schedule_blocks b
    join public.branches location on location.id = b.branch_id and location.organization_id = o.id
    cross join lateral pg_catalog.generate_series(
      p_start::timestamp, (p_end - 1)::timestamp, interval '1 day'
    ) d(day)
    where b.staff_id = s.id and b.organization_id = o.id
      and b.starts_at < ((d.day + interval '1 day') at time zone o.timezone)
      and b.ends_at > (d.day at time zone o.timezone)
  ) schedule on true
  where o.id = p_org and p_end - p_start between 1 and 31
    and case when p_team then o.team else o.personal and s.profile_id = auth.uid() end
  order by p.full_name, s.id;
$$;

revoke all on function public.mobile_calendar_availability(uuid, date, date, boolean) from public, anon, authenticated;
grant execute on function public.mobile_calendar_availability(uuid, date, date, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;

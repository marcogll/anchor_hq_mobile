begin;

create or replace function public.mobile_staff_organizations()
returns table (id uuid, name text, timezone text)
language sql stable security definer
set search_path = ''
as $$
  select o.id, o.name, o.timezone
  from public.organizations o
  where exists (
    select 1
    from public.staff s
    where s.organization_id = o.id
      and s.profile_id = auth.uid()
      and s.is_active and s.archived_at is null
  )
    and public.actor_can_access_org(auth.uid(), o.id)
  order by o.name, o.id;
$$;

create or replace function public.mobile_staff_agenda(p_org uuid, p_day date)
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
  where o.id = p_org and a.status <> 'draft'
    and a.starts_at >= (p_day::timestamp at time zone o.timezone)
    and a.starts_at < ((p_day + 7)::timestamp at time zone o.timezone)
  order by a.starts_at, a.id;
$$;

revoke all on function public.mobile_staff_organizations() from public, anon, authenticated;
revoke all on function public.mobile_staff_agenda(uuid, date) from public, anon, authenticated;
grant execute on function public.mobile_staff_organizations() to authenticated;
grant execute on function public.mobile_staff_agenda(uuid, date) to authenticated;

commit;

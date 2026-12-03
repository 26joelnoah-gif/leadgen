-- v170 (2026-12-03): terugbelafspraak op naam van een collega zetten.
-- Alleen twee nieuwe functies, geen wijziging aan bestaande tabellen of triggers.

-- 1. Collega's die aan het project van deze lead werken (team, manager of admin).
create or replace function public.terugbel_collegas(p_lead uuid)
returns table (id uuid, full_name text, role text)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  with l as (
    select ld.organization_id, ll.campaign_id
    from public.leads ld
    left join public.lead_lists ll on ll.id = ld.lead_list_id
    where ld.id = p_lead
      and ld.deleted_at is null
      and (
        public.is_admin()
        or ld.assigned_to = auth.uid()
        or ld.locked_by = auth.uid()
        or ld.lead_list_id = any (public.my_list_ids())
        or ld.lead_list_id = any (public.my_managed_list_ids())
      )
  )
  select p.id, p.full_name, p.role
  from l
  join public.profiles p on p.organization_id is not distinct from l.organization_id
  where p.id <> auth.uid()
    and p.deleted_at is null
    and coalesce(p.is_active, true)
    and p.role not in ('planning', 'extern', 'aanbrenger')
    and (
      p.role = 'admin'
      or exists (select 1 from public.campaign_managers cm
                 where cm.campaign_id = l.campaign_id and cm.manager_id = p.id)
      or exists (select 1 from public.campaign_teams ct
                 join public.team_members tm on tm.team_id = ct.team_id
                 where ct.campaign_id = l.campaign_id and tm.profile_id = p.id)
    )
  order by p.full_name;
$$;

-- 2. De terugbelafspraak die je NET zelf hebt afgeboekt op naam van een collega zetten.
create or replace function public.terugbel_voor_collega(p_lead uuid, p_collega uuid)
returns boolean
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_lead public.leads;
  v_log public.call_logs;
  v_ik text;
begin
  if auth.uid() is null or p_collega is null or p_collega = auth.uid() then
    raise exception 'Kies een collega.' using errcode = '42501';
  end if;

  -- de laatste afboeking van deze lead moet jouw terugbelafspraak van zojuist zijn
  select * into v_log from public.call_logs c
  where c.lead_id = p_lead
  order by c.disposed_at desc nulls last
  limit 1;
  if v_log.id is null or v_log.agent_id is distinct from auth.uid()
     or v_log.disposition <> 'terugbelafspraak'
     or v_log.disposed_at < now() - interval '10 minutes' then
    raise exception 'Je kunt alleen je eigen terugbelafspraak van zojuist doorzetten.' using errcode = '42501';
  end if;

  if not exists (select 1 from public.terugbel_collegas(p_lead) c where c.id = p_collega) then
    raise exception 'Deze collega werkt niet aan dit project.' using errcode = '42501';
  end if;

  select * into v_lead from public.leads where id = p_lead for update;
  if v_lead.id is null or v_lead.status <> 'terugbelafspraak' then
    raise exception 'Er is intussen al iets anders met deze lead gedaan.' using errcode = '42501';
  end if;

  perform set_config('leadgen.systeem', '1', true);
  update public.leads
  set assigned_to = p_collega, locked_by = null, locked_at = null,
      call_status = 'available', updated_at = now()
  where id = p_lead;
  perform set_config('leadgen.systeem', '', true);

  select full_name into v_ik from public.profiles where id = auth.uid();
  insert into public.notifications (profile_id, actor_id, lead_id, type, title, body) values
    (p_collega, auth.uid(), p_lead, 'terugbel_voor_jou',
     coalesce(v_ik, 'Een collega') || ' heeft een terugbelafspraak voor je gemaakt',
     coalesce(v_lead.name, 'Lead') ||
       coalesce(' - ' || to_char(v_lead.next_contact_date at time zone 'Europe/Amsterdam', 'DD-MM HH24:MI'), ''));

  return true;
end $$;

revoke all on function public.terugbel_collegas(uuid) from public, anon;
revoke all on function public.terugbel_voor_collega(uuid, uuid) from public, anon;
grant execute on function public.terugbel_collegas(uuid) to authenticated;
grant execute on function public.terugbel_voor_collega(uuid, uuid) to authenticated;

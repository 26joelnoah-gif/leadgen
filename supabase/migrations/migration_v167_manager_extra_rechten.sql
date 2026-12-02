-- v167 (2026-12-02): extra rechten voor een manager (aanleiding: Omar).
-- 1. Twee nieuwe vinkjes per medewerker: can_view_payouts en can_manage_klanten.
-- 2. Payouts en Klanten openen voor wie dat vinkje heeft.
-- 3. RPC account_actief_zetten: admin of manager zet een account (niet admin,
--    niet manager, niet jezelf) op actief of non-actief. Nooit verwijderen.
-- 4. guard_profile_privileges bewaakt ook de nieuwe vinkjes.

alter table public.profiles add column if not exists can_view_payouts boolean not null default false;
alter table public.profiles add column if not exists can_manage_klanten boolean not null default false;

create or replace function public.mag_payouts() returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select exists (select 1 from public.profiles where id = auth.uid()
    and is_active and deleted_at is null and (role = 'admin' or can_view_payouts));
$$;
create or replace function public.mag_klanten() returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select exists (select 1 from public.profiles where id = auth.uid()
    and is_active and deleted_at is null and (role = 'admin' or can_manage_klanten));
$$;
revoke all on function public.mag_payouts() from public, anon;
revoke all on function public.mag_klanten() from public, anon;
grant execute on function public.mag_payouts() to authenticated;
grant execute on function public.mag_klanten() to authenticated;

-- Payouts
drop policy if exists payouts_select_self_or_admin on public.payouts;
create policy payouts_select_self_or_admin on public.payouts for select using (
  (user_id = (select auth.uid()))
  or (((select is_admin()) or (select mag_payouts()))
      and not (organization_id is distinct from (select my_org_id())))
);
drop policy if exists payouts_write_admin on public.payouts;
create policy payouts_write_admin on public.payouts for all
  using ((select is_admin()) or (select mag_payouts()))
  with check ((select is_admin()) or (select mag_payouts()));

-- Klanten
drop policy if exists klanten_admin on public.klanten;
create policy klanten_admin on public.klanten for all
  using ((select is_admin()) or (select mag_klanten()))
  with check ((select is_admin()) or (select mag_klanten()));

-- Leads van een klant: zichtbaar voor admin of wie klanten beheert,
-- en dan nog steeds alleen binnen de gewone toegang (project/lijst).
drop policy if exists leads_select on public.leads;
create policy leads_select on public.leads for select using (
  (not (organization_id is distinct from (select my_org_id())))
  and ((klant_id is null) or (select is_admin()) or (select mag_klanten()))
  and ((select is_admin()) or (assigned_to = (select auth.uid())) or (created_by = (select auth.uid()))
    or (appointment_by = (select auth.uid()))
    or (lead_list_id = any ((select my_managed_list_ids())::uuid[]))
    or ((lead_list_id = any ((select my_list_ids())::uuid[]))
        and ((not (lead_list_id = any ((select am_list_ids())::uuid[]))) or (assigned_to is null))))
);
drop policy if exists leads_update on public.leads;
create policy leads_update on public.leads for update using (
  (not (organization_id is distinct from (select my_org_id())))
  and ((klant_id is null) or (select is_admin()) or (select mag_klanten()))
  and ((select is_admin()) or (assigned_to = (select auth.uid())) or (created_by = (select auth.uid()))
    or (lead_list_id = any ((select my_managed_list_ids())::uuid[]))
    or ((lead_list_id = any ((select my_list_ids())::uuid[]))
        and ((not (lead_list_id = any ((select am_list_ids())::uuid[]))) or (assigned_to is null))))
) with check (not (organization_id is distinct from (select my_org_id())));

-- Guard: nieuwe vinkjes mag alleen een admin zetten
create or replace function public.guard_profile_privileges()
 returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
  if auth.uid() is null then return new; end if;
  if public.leadgen_systeem() then return new; end if;

  if (new.role is distinct from old.role
      or new.organization_id is distinct from old.organization_id)
     and not public.is_admin() then
    if not (new.role = old.role and old.organization_id is null) then
      raise exception 'Geen rechten om role of organization_id te wijzigen';
    end if;
  end if;

  if not public.is_admin() and (
    new.can_manage_leads IS DISTINCT FROM old.can_manage_leads or
    new.can_view_rates   IS DISTINCT FROM old.can_view_rates or
    new.can_manage_team  IS DISTINCT FROM old.can_manage_team or
    new.can_export_data  IS DISTINCT FROM old.can_export_data or
    new.can_edit_flows   IS DISTINCT FROM old.can_edit_flows or
    new.kpi_only         IS DISTINCT FROM old.kpi_only or
    new.can_manage_queue IS DISTINCT FROM old.can_manage_queue or
    new.is_active        IS DISTINCT FROM old.is_active or
    new.can_create_users IS DISTINCT FROM old.can_create_users or
    new.can_send_overeenkomsten IS DISTINCT FROM old.can_send_overeenkomsten or
    new.can_view_agenda  IS DISTINCT FROM old.can_view_agenda or
    new.can_view_payouts IS DISTINCT FROM old.can_view_payouts or
    new.can_manage_klanten IS DISTINCT FROM old.can_manage_klanten
  ) then
    raise exception 'Geen rechten om rechten-instellingen te wijzigen';
  end if;

  return new;
end
$function$;

-- Account op actief / non-actief (manager of admin), nooit verwijderen
create or replace function public.account_actief_zetten(p_user uuid, p_actief boolean)
 returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_me public.profiles; v_doel public.profiles; v_n int := 0;
begin
  select * into v_me from public.profiles where id = auth.uid();
  if v_me.id is null or not v_me.is_active or v_me.deleted_at is not null
     or v_me.role not in ('admin', 'manager') then
    raise exception 'Alleen een admin of manager mag accounts op non-actief zetten.' using errcode = '42501';
  end if;
  if p_user = v_me.id then
    raise exception 'Je kunt je eigen account niet op non-actief zetten.' using errcode = '42501';
  end if;
  select * into v_doel from public.profiles where id = p_user and deleted_at is null;
  if v_doel.id is null then
    raise exception 'Account niet gevonden.';
  end if;
  if v_doel.organization_id is distinct from v_me.organization_id then
    raise exception 'Dit account hoort bij een andere organisatie.' using errcode = '42501';
  end if;
  if v_me.role <> 'admin' and v_doel.role in ('admin', 'manager') then
    raise exception 'Een admin of manager kan alleen de beheerder op non-actief zetten.' using errcode = '42501';
  end if;
  if v_doel.is_active = p_actief then
    return 0;
  end if;

  perform set_config('leadgen.systeem', '1', true);
  update public.profiles set is_active = p_actief where id = p_user;
  perform set_config('leadgen.systeem', '', true);

  insert into public.account_functie_log (actor_id, target_id, van_rol, naar_rol)
  values (v_me.id, p_user, case when p_actief then 'inactief' else 'actief' end,
                           case when p_actief then 'actief' else 'inactief' end);

  if not p_actief then
    v_n := public.leads_vrijgeven_van(p_user);
  end if;
  return coalesce(v_n, 0);
end
$function$;
revoke all on function public.account_actief_zetten(uuid, boolean) from public, anon;
grant execute on function public.account_actief_zetten(uuid, boolean) to authenticated;

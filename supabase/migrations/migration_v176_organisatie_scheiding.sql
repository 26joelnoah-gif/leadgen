-- v176 (09-12-2026): een externe partij (NL Motion / Nathan) in een eigen organisatie.
-- Toegepast via MCP in drie delen (v176a/b/c) + een data-stap. Dit bestand is idempotent.
set lock_timeout = '5s';

-- 1. Admin die eigenaar is van een organisatie (organizations.owner_id) mag de gegevens ervan lezen.
do $$
declare t text;
begin
  for t in
    select c.table_name
    from information_schema.columns c
    join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
    where c.table_schema = 'public' and c.column_name = 'organization_id'
      and c.table_name not in ('profiles', 'google_agenda_accounts', 'app_errors', 'campaigns', 'lead_lists', 'leads')
  loop
    execute format('drop policy if exists %I on public.%I', t || '_eigenaar_select', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using ((select public.is_admin()) and organization_id in (select public.my_owned_org_ids()))',
      t || '_eigenaar_select', t);
  end loop;
end $$;

-- Projecten, lijsten en leads: eigenaar mag ook beheren.
do $$
declare t text;
begin
  foreach t in array array['campaigns', 'lead_lists', 'leads'] loop
    execute format('drop policy if exists %I on public.%I', t || '_eigenaar', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using ((select public.is_admin()) and organization_id in (select public.my_owned_org_ids())) with check ((select public.is_admin()) and organization_id in (select public.my_owned_org_ids()))',
      t || '_eigenaar', t);
  end loop;
end $$;

-- 2. Tabellen zonder organisatie-kolom. Voor de hoofdomgeving (organisatie leeg) verandert er niets.
drop policy if exists afmeldingen_org on public.afmeldingen;
create policy afmeldingen_org on public.afmeldingen as restrictive for select to authenticated
  using ((select public.my_org_id()) is null or campaign_id in (select id from public.campaigns));

drop policy if exists compliance_meldingen_org_select on public.compliance_meldingen;
create policy compliance_meldingen_org_select on public.compliance_meldingen as restrictive for select to authenticated
  using ((select public.my_org_id()) is null or created_by = (select auth.uid()) or campaign_id in (select id from public.campaigns));
drop policy if exists compliance_meldingen_org_update on public.compliance_meldingen;
create policy compliance_meldingen_org_update on public.compliance_meldingen as restrictive for update to authenticated
  using ((select public.my_org_id()) is null or campaign_id in (select id from public.campaigns));

drop policy if exists dagdoelen_org on public.dagdoelen;
create policy dagdoelen_org on public.dagdoelen as restrictive for select to authenticated
  using (user_id = (select auth.uid()) or user_id in (select id from public.profiles));

drop policy if exists profile_tools_org on public.profile_tools;
create policy profile_tools_org on public.profile_tools as restrictive for select to authenticated
  using (profile_id = (select auth.uid()) or profile_id in (select id from public.profiles));

drop policy if exists custom_dispositions_org on public.custom_dispositions;
create policy custom_dispositions_org on public.custom_dispositions as restrictive for select to authenticated
  using ((select public.my_org_id()) is null or campaign_id is null or campaign_id in (select id from public.campaigns));

drop policy if exists chat_channels_org on public.chat_channels;
create policy chat_channels_org on public.chat_channels as restrictive for select to authenticated
  using ((select public.is_admin()) or not (organization_id is distinct from (select public.my_org_id())));

-- 3. Een lijst krijgt de organisatie van zijn project; een lead en een call_log die van hun lijst.
create or replace function public.org_erven()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_gevonden boolean := false;
begin
  if tg_table_name = 'lead_lists' then
    if new.campaign_id is null then return new; end if;
    select organization_id, true into v_org, v_gevonden from public.campaigns where id = new.campaign_id;
  else
    if new.lead_list_id is null then return new; end if;
    select organization_id, true into v_org, v_gevonden from public.lead_lists where id = new.lead_list_id;
  end if;
  if v_gevonden then new.organization_id := v_org; end if;
  return new;
end $$;
revoke all on function public.org_erven() from public, anon, authenticated;

create or replace trigger tr_lead_lists_org_erven before insert or update of campaign_id on public.lead_lists
  for each row execute function public.org_erven();
create or replace trigger tr_call_logs_org_erven before insert on public.call_logs
  for each row execute function public.org_erven();
create or replace trigger tr_leads_org_erven before insert or update of lead_list_id on public.leads
  for each row execute function public.org_erven();

-- 4. v143 (manager beheert de bellers in de teams van zijn projecten) staat in
--    migration_v143_manager_team_leden.sql en is nu ook uitgevoerd.

-- 5. nieuw_account_afronden: een manager in een eigen organisatie -> het nieuwe account
--    (beller/backoffice/accountmanager) komt meteen in de teams van zijn projecten in die organisatie.
--    Toegevoegd blok aan het einde van de functie:
--
--  IF NOT v_is_admin AND v_maker.role = 'manager' AND v_maker.organization_id IS NOT NULL
--     AND v_rol IN ('employee', 'backoffice', 'accountmanager') THEN
--    INSERT INTO public.team_members (team_id, profile_id)
--    SELECT DISTINCT ct.team_id, p_user
--      FROM public.campaign_managers cm
--      JOIN public.campaigns c ON c.id = cm.campaign_id AND c.deleted_at IS NULL
--                             AND c.organization_id = v_maker.organization_id
--      JOIN public.campaign_teams ct ON ct.campaign_id = c.id
--     WHERE cm.manager_id = v_maker.id
--    ON CONFLICT (team_id, profile_id) DO NOTHING;
--  END IF;

-- 6. Data (eenmalig, met set_config('leadgen.systeem','1')): organisatie "NL Motion" (slug nl-motion,
--    eigenaar Noah); project NLMotion + lijsten + 99 leads + profiel Nathan naar die organisatie;
--    team "NL MOTION" (created_by Nathan) gekoppeld aan het project; dubbel project NLMOTION
--    (eec7ae9b) op deleted_at gezet.

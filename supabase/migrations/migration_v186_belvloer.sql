-- v186 (2026-12-15): digitale belvloer per project. Toegepast in Supabase.
-- Regels:
--  * toegang = mijn_belvloer_ids(): project heeft belvloer_enabled, en je bent
--    admin (eigen organisatie of eigenaar), manager van het project of lid van
--    een team van het project. Planning / extern / aanbrenger nooit.
--  * beheer = mijn_belvloer_beheer_ids(): admin of manager van dat project.
--  * geen cijfers per persoon: de teller is opgeteld over het team.
--  * geen FK naar profiles / campaigns / leads (die lopen via MCP vast op het
--    slot, zie dagdoelen v150); opruimen gaat via pg_cron.
set local lock_timeout = '5s';

alter table public.campaigns
  add column if not exists belvloer_enabled boolean not null default false,
  add column if not exists belkamer_url text,
  add column if not exists belvloer_dagdoel integer,
  add column if not exists belvloer_focus text;
alter table public.campaigns
  add constraint campaigns_belkamer_url_check check (belkamer_url is null or (belkamer_url ~ '^https://[^\s]+$' and length(belkamer_url) <= 500)),
  add constraint campaigns_belvloer_dagdoel_check check (belvloer_dagdoel is null or belvloer_dagdoel between 1 and 500),
  add constraint campaigns_belvloer_focus_check check (belvloer_focus is null or length(belvloer_focus) <= 200);

create or replace function public.mijn_belvloer_ids()
returns uuid[] language sql stable security definer set search_path to 'public', 'pg_temp' as $f$
  select coalesce(array_agg(c.id), '{}')
  from public.campaigns c
  where c.deleted_at is null and c.belvloer_enabled
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.deleted_at is null
                and coalesce(p.is_active, false) and p.role not in ('planning', 'extern', 'aanbrenger'))
    and (
      (public.is_admin() and (c.organization_id is not distinct from public.my_org_id()
                              or c.organization_id in (select public.my_owned_org_ids())))
      or (c.organization_id is not distinct from public.my_org_id() and (
        exists (select 1 from public.campaign_managers cm where cm.campaign_id = c.id and cm.manager_id = auth.uid())
        or exists (select 1 from public.campaign_teams ct where ct.campaign_id = c.id and ct.team_id = any (public.my_team_ids()))
      ))
    );
$f$;

create or replace function public.mijn_belvloer_beheer_ids()
returns uuid[] language sql stable security definer set search_path to 'public', 'pg_temp' as $f$
  select coalesce(array_agg(x), '{}')
  from unnest(public.mijn_belvloer_ids()) x
  where public.is_admin() or x = any (public.my_managed_campaign_ids());
$f$;

create table if not exists public.belvloer_aanwezig (
  profile_id uuid primary key,
  campaign_id uuid not null,
  stand text not null default 'online' check (stand in ('belt', 'online', 'pauze')),
  pauze_tot timestamptz,
  gezien_at timestamptz not null default now()
);
create index if not exists belvloer_aanwezig_campaign_idx on public.belvloer_aanwezig (campaign_id, gezien_at desc);

create table if not exists public.belvloer_berichten (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null,
  profile_id uuid,
  soort text not null default 'chat' check (soort in ('chat', 'tip', 'afspraak', 'deal', 'doel', 'blok', 'blok_klaar', 'hulp')),
  tekst text check (tekst is null or length(tekst) <= 1000),
  created_at timestamptz not null default now()
);
create index if not exists belvloer_berichten_campaign_idx on public.belvloer_berichten (campaign_id, created_at desc);

create table if not exists public.belvloer_reacties (
  bericht_id uuid not null references public.belvloer_berichten (id) on delete cascade,
  profile_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (bericht_id, profile_id)
);

create table if not exists public.belvloer_blokken (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null,
  start_at timestamptz not null default now(),
  eind_at timestamptz not null,
  door uuid,
  gestopt_at timestamptz,
  klaar_gemeld boolean not null default false
);
create index if not exists belvloer_blokken_campaign_idx on public.belvloer_blokken (campaign_id, start_at desc);

alter table public.belvloer_aanwezig enable row level security;
alter table public.belvloer_berichten enable row level security;
alter table public.belvloer_reacties enable row level security;
alter table public.belvloer_blokken enable row level security;

create policy belvloer_aanwezig_select on public.belvloer_aanwezig for select to authenticated
  using (campaign_id = any ((select public.mijn_belvloer_ids())::uuid[]));
create policy belvloer_aanwezig_insert on public.belvloer_aanwezig for insert to authenticated
  with check (profile_id = (select auth.uid()) and campaign_id = any ((select public.mijn_belvloer_ids())::uuid[]));
create policy belvloer_aanwezig_update on public.belvloer_aanwezig for update to authenticated
  using (profile_id = (select auth.uid()))
  with check (profile_id = (select auth.uid()) and campaign_id = any ((select public.mijn_belvloer_ids())::uuid[]));
create policy belvloer_aanwezig_delete on public.belvloer_aanwezig for delete to authenticated
  using (profile_id = (select auth.uid()));

create policy belvloer_berichten_select on public.belvloer_berichten for select to authenticated
  using (campaign_id = any ((select public.mijn_belvloer_ids())::uuid[])
         and (soort <> 'hulp' or profile_id = (select auth.uid())
              or campaign_id = any ((select public.mijn_belvloer_beheer_ids())::uuid[])));
create policy belvloer_berichten_insert on public.belvloer_berichten for insert to authenticated
  with check (profile_id = (select auth.uid()) and soort in ('chat', 'tip')
              and length(trim(coalesce(tekst, ''))) > 0
              and campaign_id = any ((select public.mijn_belvloer_ids())::uuid[]));
-- alleen de kolom soort mag aangepast worden (chat <-> tip), zie de grants onderaan
create policy belvloer_berichten_update on public.belvloer_berichten for update to authenticated
  using (soort in ('chat', 'tip') and campaign_id = any ((select public.mijn_belvloer_ids())::uuid[])
         and (profile_id = (select auth.uid()) or campaign_id = any ((select public.mijn_belvloer_beheer_ids())::uuid[])))
  with check (soort in ('chat', 'tip') and campaign_id = any ((select public.mijn_belvloer_ids())::uuid[]));
create policy belvloer_berichten_delete on public.belvloer_berichten for delete to authenticated
  using ((soort in ('chat', 'tip') and profile_id = (select auth.uid()))
         or campaign_id = any ((select public.mijn_belvloer_beheer_ids())::uuid[]));

create policy belvloer_reacties_select on public.belvloer_reacties for select to authenticated
  using (bericht_id in (select b.id from public.belvloer_berichten b));
create policy belvloer_reacties_insert on public.belvloer_reacties for insert to authenticated
  with check (profile_id = (select auth.uid()) and bericht_id in (select b.id from public.belvloer_berichten b));
create policy belvloer_reacties_delete on public.belvloer_reacties for delete to authenticated
  using (profile_id = (select auth.uid()));

create policy belvloer_blokken_select on public.belvloer_blokken for select to authenticated
  using (campaign_id = any ((select public.mijn_belvloer_ids())::uuid[]));

revoke all on public.belvloer_aanwezig, public.belvloer_berichten, public.belvloer_reacties, public.belvloer_blokken from anon;
revoke update on public.belvloer_berichten from authenticated;
grant update (soort) on public.belvloer_berichten to authenticated;
revoke insert, update, delete on public.belvloer_blokken from authenticated;

alter publication supabase_realtime add table public.belvloer_berichten, public.belvloer_aanwezig, public.belvloer_reacties, public.belvloer_blokken;

-- ---------- deel 2: functies ----------

create or replace function public.mijn_belvloer_projecten()
returns table (id uuid, naam text, beheer boolean)
language sql stable security definer set search_path to 'public', 'pg_temp' as $f$
  select c.id, c.name, c.id = any (public.mijn_belvloer_beheer_ids())
  from public.campaigns c
  where c.id = any (public.mijn_belvloer_ids())
  order by c.name;
$f$;

create or replace function public.belvloer_stand(p_campaign uuid)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare
  v_c public.campaigns;
  v_dag timestamptz := date_trunc('day', now() at time zone 'Europe/Amsterdam') at time zone 'Europe/Amsterdam';
  v_teller jsonb;
  v_leden jsonb;
  v_blok jsonb;
  r public.belvloer_blokken;
  v_b int; v_a int;
begin
  if auth.uid() is null or not (p_campaign = any (public.mijn_belvloer_ids())) then
    raise exception 'Je hebt geen toegang tot deze belvloer.' using errcode = '42501';
  end if;
  select * into v_c from public.campaigns where id = p_campaign;

  select jsonb_build_object(
           'belletjes', count(*) filter (where coalesce(cl.source, '') = ''),
           'afspraken', count(*) filter (where cl.disposition = 'afspraak_gemaakt'),
           'deals', count(*) filter (where cl.disposition in ('deal', 'bruto_deal')))
    into v_teller
  from public.call_logs cl
  join public.lead_lists ll on ll.id = cl.lead_list_id
  where ll.campaign_id = p_campaign and cl.created_at >= v_dag
    and coalesce(cl.source, '') <> 'am_release' and cl.disposition <> 'teruggezet';

  -- afgelopen belblokken 1 keer melden in de feed
  for r in select * from public.belvloer_blokken b
           where b.campaign_id = p_campaign and not b.klaar_gemeld
             and (b.gestopt_at is not null or b.eind_at <= now())
           for update skip locked
  loop
    select count(*) filter (where coalesce(cl.source, '') = ''), count(*) filter (where cl.disposition = 'afspraak_gemaakt')
      into v_b, v_a
    from public.call_logs cl join public.lead_lists ll on ll.id = cl.lead_list_id
    where ll.campaign_id = p_campaign and cl.created_at >= r.start_at
      and cl.created_at <= least(r.eind_at, coalesce(r.gestopt_at, r.eind_at))
      and coalesce(cl.source, '') <> 'am_release' and cl.disposition <> 'teruggezet';
    insert into public.belvloer_berichten (campaign_id, profile_id, soort, tekst)
    values (p_campaign, null, 'blok_klaar', v_b || ' belletjes, ' || v_a || case when v_a = 1 then ' afspraak' else ' afspraken' end);
    update public.belvloer_blokken set klaar_gemeld = true where id = r.id;
  end loop;

  select jsonb_build_object('id', b.id, 'start_at', b.start_at, 'eind_at', b.eind_at,
           'belletjes', (select count(*) from public.call_logs cl join public.lead_lists ll on ll.id = cl.lead_list_id
                         where ll.campaign_id = p_campaign and cl.created_at >= b.start_at and coalesce(cl.source, '') = ''
                           and cl.disposition <> 'teruggezet'),
           'afspraken', (select count(*) from public.call_logs cl join public.lead_lists ll on ll.id = cl.lead_list_id
                         where ll.campaign_id = p_campaign and cl.created_at >= b.start_at and cl.disposition = 'afspraak_gemaakt'
                           and coalesce(cl.source, '') <> 'am_release'))
    into v_blok
  from public.belvloer_blokken b
  where b.campaign_id = p_campaign and b.gestopt_at is null and b.eind_at > now()
  order by b.start_at desc limit 1;

  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'naam', p.full_name, 'rol', p.role) order by p.full_name), '[]'::jsonb)
    into v_leden
  from public.profiles p
  where p.deleted_at is null and coalesce(p.is_active, false) and p.role not in ('planning', 'extern', 'aanbrenger')
    and (
      (p.organization_id is not distinct from v_c.organization_id and (
        exists (select 1 from public.campaign_managers cm where cm.campaign_id = p_campaign and cm.manager_id = p.id)
        or exists (select 1 from public.campaign_teams ct join public.team_members tm on tm.team_id = ct.team_id
                   where ct.campaign_id = p_campaign and tm.profile_id = p.id)))
      or exists (select 1 from public.belvloer_aanwezig a
                 where a.profile_id = p.id and a.campaign_id = p_campaign and a.gezien_at > now() - interval '3 minutes')
    );

  return jsonb_build_object(
    'project', jsonb_build_object('id', v_c.id, 'naam', v_c.name, 'belkamer_url', v_c.belkamer_url,
                                  'dagdoel', v_c.belvloer_dagdoel, 'focus', v_c.belvloer_focus),
    'beheer', p_campaign = any (public.mijn_belvloer_beheer_ids()),
    'leden', v_leden, 'teller', v_teller, 'blok', v_blok, 'nu', now());
end $f$;

create or replace function public.belvloer_instellen(p_campaign uuid, p_focus text, p_dagdoel integer, p_belkamer text)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare v_url text := nullif(trim(coalesce(p_belkamer, '')), '');
begin
  if auth.uid() is null or not (p_campaign = any (public.mijn_belvloer_beheer_ids())) then
    raise exception 'Alleen een admin of de manager van dit project mag dit instellen.' using errcode = '42501';
  end if;
  if v_url is not null and not (v_url ~ '^https://[^\s]+$' and length(v_url) <= 500) then
    raise exception 'De link van de belkamer moet beginnen met https://' using errcode = '22023';
  end if;
  if p_dagdoel is not null and not (p_dagdoel between 1 and 500) then
    raise exception 'Het teamdoel moet tussen 1 en 500 liggen.' using errcode = '22023';
  end if;
  update public.campaigns
     set belvloer_focus = nullif(left(trim(coalesce(p_focus, '')), 200), ''),
         belvloer_dagdoel = p_dagdoel,
         belkamer_url = v_url
   where id = p_campaign;
end $f$;

create or replace function public.belvloer_blok_start(p_campaign uuid, p_minuten integer)
returns uuid language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare v_id uuid;
begin
  if auth.uid() is null or not (p_campaign = any (public.mijn_belvloer_beheer_ids())) then
    raise exception 'Alleen een admin of de manager van dit project mag een belblok starten.' using errcode = '42501';
  end if;
  if p_minuten is null or p_minuten not between 10 and 120 then
    raise exception 'Een belblok duurt 10 tot 120 minuten.' using errcode = '22023';
  end if;
  if exists (select 1 from public.belvloer_blokken b where b.campaign_id = p_campaign and b.gestopt_at is null and b.eind_at > now()) then
    raise exception 'Er loopt al een belblok.' using errcode = '22023';
  end if;
  insert into public.belvloer_blokken (campaign_id, eind_at, door)
  values (p_campaign, now() + make_interval(mins => p_minuten), auth.uid()) returning id into v_id;
  insert into public.belvloer_berichten (campaign_id, profile_id, soort, tekst)
  values (p_campaign, auth.uid(), 'blok', p_minuten || ' min');
  return v_id;
end $f$;

create or replace function public.belvloer_blok_stop(p_campaign uuid)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
begin
  if auth.uid() is null or not (p_campaign = any (public.mijn_belvloer_beheer_ids())) then
    raise exception 'Alleen een admin of de manager van dit project mag een belblok stoppen.' using errcode = '42501';
  end if;
  update public.belvloer_blokken set gestopt_at = now()
   where campaign_id = p_campaign and gestopt_at is null and eind_at > now();
end $f$;

create or replace function public.belvloer_hulp(p_campaign uuid, p_lead uuid default null, p_tekst text default null)
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare
  v_naam text; v_lead_naam text; v_org uuid; v_tekst text := nullif(left(trim(coalesce(p_tekst, '')), 300), '');
  v_n int := 0;
begin
  if auth.uid() is null or not (p_campaign = any (public.mijn_belvloer_ids())) then
    raise exception 'Je hebt geen toegang tot deze belvloer.' using errcode = '42501';
  end if;
  if public.rate_limit_hit('belvloer-hulp:' || auth.uid()::text, 5, 600) then
    raise exception 'Je hebt net al hulp gevraagd. Wacht een paar minuten.' using errcode = '22023';
  end if;
  select coalesce(nullif(trim(full_name), ''), 'Een collega') into v_naam from public.profiles where id = auth.uid();
  select organization_id into v_org from public.campaigns where id = p_campaign;
  if p_lead is not null then
    select l.name into v_lead_naam from public.leads l join public.lead_lists ll on ll.id = l.lead_list_id
    where l.id = p_lead and ll.campaign_id = p_campaign and l.deleted_at is null;
    if v_lead_naam is null then p_lead := null; end if;
  end if;

  insert into public.belvloer_berichten (campaign_id, profile_id, soort, tekst)
  values (p_campaign, auth.uid(), 'hulp', v_tekst);

  with ontvangers as (
    select p.id from public.profiles p
    join public.campaign_managers cm on cm.manager_id = p.id and cm.campaign_id = p_campaign
    where p.deleted_at is null and coalesce(p.is_active, false) and p.id <> auth.uid()
  ), terugval as (
    select p.id from public.profiles p
    where p.role = 'admin' and p.deleted_at is null and coalesce(p.is_active, false) and p.id <> auth.uid()
      and (p.organization_id is not distinct from v_org
           or exists (select 1 from public.organizations o where o.id = v_org and o.owner_id = p.id))
      and not exists (select 1 from ontvangers)
  ), ins as (
    insert into public.notifications (profile_id, actor_id, lead_id, type, title, body)
    select x.id, auth.uid(), p_lead, 'belvloer_hulp', 'Hulp gevraagd door ' || v_naam,
           concat_ws(' ', case when v_lead_naam is not null then 'Lead: ' || v_lead_naam || '.' end, v_tekst)
    from (select id from ontvangers union select id from terugval) x
    returning 1
  )
  select count(*) into v_n from ins;
  return v_n;
end $f$;

-- afspraak of deal = automatisch bericht in de feed; teamdoel gehaald = 1 keer per dag.
-- Een fout hier mag een afboeking nooit tegenhouden.
create or replace function public.belvloer_bij_afboeking()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare v_camp uuid; v_doel int; v_n int;
  v_dag timestamptz := date_trunc('day', now() at time zone 'Europe/Amsterdam') at time zone 'Europe/Amsterdam';
begin
  begin
    if new.disposition not in ('afspraak_gemaakt', 'deal', 'bruto_deal') or coalesce(new.source, '') = 'am_release' then
      return new;
    end if;
    select c.id, c.belvloer_dagdoel into v_camp, v_doel
    from public.lead_lists ll join public.campaigns c on c.id = ll.campaign_id
    where ll.id = new.lead_list_id and c.belvloer_enabled and c.deleted_at is null
      and coalesce(c.type, 'sales') not in ('recruitment');
    if v_camp is null then return new; end if;

    insert into public.belvloer_berichten (campaign_id, profile_id, soort)
    values (v_camp, new.agent_id, case when new.disposition = 'afspraak_gemaakt' then 'afspraak' else 'deal' end);

    if new.disposition = 'afspraak_gemaakt' and v_doel is not null then
      select count(*) into v_n from public.call_logs cl join public.lead_lists ll on ll.id = cl.lead_list_id
      where ll.campaign_id = v_camp and cl.created_at >= v_dag and cl.disposition = 'afspraak_gemaakt'
        and coalesce(cl.source, '') <> 'am_release';
      if v_n >= v_doel and not exists (select 1 from public.belvloer_berichten b
                                       where b.campaign_id = v_camp and b.soort = 'doel' and b.created_at >= v_dag) then
        insert into public.belvloer_berichten (campaign_id, soort, tekst) values (v_camp, 'doel', v_doel::text);
      end if;
    end if;
  exception when others then
    null;
  end;
  return new;
end $f$;

-- (toegepast zonder 'drop trigger if exists': de trigger bestond nog niet)
create trigger tr_call_logs_belvloer after insert on public.call_logs
  for each row execute function public.belvloer_bij_afboeking();

create or replace function public.belvloer_opruimen()
returns void language sql security definer set search_path to 'public', 'pg_temp' as $f$
  delete from public.belvloer_berichten where created_at < now() - interval '30 days' and soort <> 'tip';
  delete from public.belvloer_berichten where created_at < now() - interval '180 days';
  delete from public.belvloer_aanwezig where gezien_at < now() - interval '1 day';
  delete from public.belvloer_blokken where start_at < now() - interval '30 days';
$f$;

revoke all on function public.mijn_belvloer_ids(), public.mijn_belvloer_beheer_ids(), public.mijn_belvloer_projecten(),
  public.belvloer_stand(uuid), public.belvloer_instellen(uuid, text, integer, text), public.belvloer_blok_start(uuid, integer),
  public.belvloer_blok_stop(uuid), public.belvloer_hulp(uuid, uuid, text), public.belvloer_bij_afboeking(), public.belvloer_opruimen()
  from public, anon;
grant execute on function public.mijn_belvloer_ids(), public.mijn_belvloer_beheer_ids(), public.mijn_belvloer_projecten(),
  public.belvloer_stand(uuid), public.belvloer_instellen(uuid, text, integer, text), public.belvloer_blok_start(uuid, integer),
  public.belvloer_blok_stop(uuid), public.belvloer_hulp(uuid, uuid, text) to authenticated;

select cron.schedule('reachconnect-belvloer-opruimen', '17 3 * * *', $c$select public.belvloer_opruimen()$c$);

-- v186b (zelfde dag): berichten van het team per project aan of uit. Standaard
-- uit: praten gaat in Discord, de belvloer toont alleen de automatische regels.
alter table public.campaigns add column if not exists belvloer_chat boolean not null default false;
alter policy belvloer_berichten_insert on public.belvloer_berichten
  with check (profile_id = (select auth.uid()) and soort in ('chat', 'tip')
              and length(trim(coalesce(tekst, ''))) > 0
              and campaign_id = any ((select public.mijn_belvloer_ids())::uuid[])
              and exists (select 1 from public.campaigns c where c.id = campaign_id and c.belvloer_chat));

-- v186c (zelfde dag): besluit Noah: berichten wel aan, de oude teamchat gaat uit.
alter table public.campaigns alter column belvloer_chat set default true;
update public.campaigns set belvloer_chat = true where belvloer_chat = false;

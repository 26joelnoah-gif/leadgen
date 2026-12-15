-- v188 (2026-12-16): belvloer
-- 1. Hulpvragen krijgen een eigen tabel met tijden: wie vroeg, wanneer, wie loste
--    het op en wanneer. De beller kan intrekken, de manager/admin meldt af als
--    opgelost. Zo is later te zien hoe snel hulp komt en van wie.
-- 2. Berichten blijven nog maar 24 uur staan (tips 180 dagen, zoals het was).
--    Opruimen draait nu elk uur in plaats van 1 keer per nacht.
-- Geen FK naar profiles/campaigns/leads (lock, zie v150). Toegang via
-- mijn_belvloer_ids() / mijn_belvloer_beheer_ids(), net als de rest van v186.

create table if not exists public.belvloer_hulpvragen (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null,
  profile_id uuid not null,            -- wie vroeg hulp
  lead_id uuid,
  tekst text check (tekst is null or length(tekst) <= 300),
  bericht_id uuid,                     -- de regel in de feed (voor oude tabbladen)
  status text not null default 'open' check (status in ('open', 'ingetrokken', 'opgelost', 'verlopen')),
  gemeld_aan integer not null default 0,
  gevraagd_at timestamptz not null default now(),
  afgehandeld_at timestamptz,
  afgehandeld_door uuid
);
create index if not exists belvloer_hulpvragen_campaign_idx on public.belvloer_hulpvragen (campaign_id, gevraagd_at desc);
create index if not exists belvloer_hulpvragen_open_idx on public.belvloer_hulpvragen (campaign_id) where status = 'open';

alter table public.belvloer_hulpvragen enable row level security;
-- lezen: de vrager zelf, of admin/manager van het project. Schrijven alleen via de RPC's.
create policy belvloer_hulpvragen_select on public.belvloer_hulpvragen for select to authenticated
  using (campaign_id = any ((select public.mijn_belvloer_ids())::uuid[])
         and (profile_id = (select auth.uid())
              or campaign_id = any ((select public.mijn_belvloer_beheer_ids())::uuid[])));
revoke all on public.belvloer_hulpvragen from anon, public;
revoke insert, update, delete, truncate on public.belvloer_hulpvragen from authenticated;
grant select on public.belvloer_hulpvragen to authenticated;

alter publication supabase_realtime add table public.belvloer_hulpvragen;

-- Hulp vragen: zelfde als v186, plus een rij in belvloer_hulpvragen.
-- Max 1 open hulpvraag per persoon per project.
create or replace function public.belvloer_hulp(p_campaign uuid, p_lead uuid default null, p_tekst text default null)
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare
  v_naam text; v_lead_naam text; v_org uuid; v_tekst text := nullif(left(trim(coalesce(p_tekst, '')), 300), '');
  v_n int := 0; v_bericht uuid; v_vraag uuid;
begin
  if auth.uid() is null or not (p_campaign = any (public.mijn_belvloer_ids())) then
    raise exception 'Je hebt geen toegang tot deze belvloer.' using errcode = '42501';
  end if;
  if exists (select 1 from public.belvloer_hulpvragen h
             where h.campaign_id = p_campaign and h.profile_id = auth.uid() and h.status = 'open'
               and h.gevraagd_at > now() - interval '24 hours') then
    raise exception 'Je hulpvraag staat nog open. Trek hem eerst in als het al is opgelost.' using errcode = '22023';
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
  values (p_campaign, auth.uid(), 'hulp', v_tekst)
  returning id into v_bericht;

  insert into public.belvloer_hulpvragen (campaign_id, profile_id, lead_id, tekst, bericht_id)
  values (p_campaign, auth.uid(), p_lead, v_tekst, v_bericht)
  returning id into v_vraag;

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
  update public.belvloer_hulpvragen set gemeld_aan = v_n where id = v_vraag;
  return v_n;
end $f$;

-- Intrekken (alleen de vrager) of afmelden als opgelost (admin/manager van het
-- project, niet de vrager zelf: anders zegt de tijd niets over wie hielp).
create or replace function public.belvloer_hulp_afhandelen(p_id uuid, p_actie text)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare v public.belvloer_hulpvragen; v_naam text;
begin
  if auth.uid() is null then
    raise exception 'Niet ingelogd.' using errcode = '42501';
  end if;
  if p_actie not in ('intrekken', 'opgelost') then
    raise exception 'Onbekende actie.' using errcode = '22023';
  end if;
  select * into v from public.belvloer_hulpvragen where id = p_id for update;
  if v.id is null or not (v.campaign_id = any (public.mijn_belvloer_ids())) then
    raise exception 'Deze hulpvraag bestaat niet (meer).' using errcode = '42501';
  end if;
  if v.status <> 'open' then
    raise exception 'Deze hulpvraag is al afgehandeld.' using errcode = '22023';
  end if;

  if p_actie = 'intrekken' then
    if v.profile_id <> auth.uid() then
      raise exception 'Alleen wie de hulp vroeg kan hem intrekken.' using errcode = '42501';
    end if;
  else
    if v.profile_id = auth.uid() then
      raise exception 'Je eigen hulpvraag trek je in.' using errcode = '22023';
    end if;
    if not (v.campaign_id = any (public.mijn_belvloer_beheer_ids())) then
      raise exception 'Alleen een admin of de manager van dit project kan afmelden.' using errcode = '42501';
    end if;
  end if;

  update public.belvloer_hulpvragen
     set status = case when p_actie = 'intrekken' then 'ingetrokken' else 'opgelost' end,
         afgehandeld_at = now(), afgehandeld_door = auth.uid()
   where id = p_id;
  if v.bericht_id is not null then
    delete from public.belvloer_berichten where id = v.bericht_id and soort = 'hulp';
  end if;

  if p_actie = 'opgelost' then
    select coalesce(nullif(trim(full_name), ''), 'Je manager') into v_naam from public.profiles where id = auth.uid();
    insert into public.notifications (profile_id, actor_id, lead_id, type, title, body)
    values (v.profile_id, auth.uid(), v.lead_id, 'belvloer_hulp_opgelost', 'Je hulpvraag is afgemeld', v_naam || ' heeft je hulpvraag afgemeld als opgelost.');
  end if;
end $f$;

-- Berichten 24 uur, tips 180 dagen. Een open hulpvraag van meer dan 24 uur
-- oud verloopt. Hulpvragen zelf blijven 2 jaar staan voor het overzicht.
create or replace function public.belvloer_opruimen()
returns void language sql security definer set search_path to 'public', 'pg_temp' as $f$
  update public.belvloer_hulpvragen set status = 'verlopen', afgehandeld_at = now()
   where status = 'open' and gevraagd_at < now() - interval '24 hours';
  delete from public.belvloer_berichten where created_at < now() - interval '24 hours' and soort <> 'tip';
  delete from public.belvloer_berichten where created_at < now() - interval '180 days';
  delete from public.belvloer_aanwezig where gezien_at < now() - interval '1 day';
  delete from public.belvloer_blokken where start_at < now() - interval '30 days';
  delete from public.belvloer_hulpvragen where gevraagd_at < now() - interval '2 years';
$f$;

revoke all on function public.belvloer_hulp(uuid, uuid, text), public.belvloer_hulp_afhandelen(uuid, text), public.belvloer_opruimen()
  from public, anon;
grant execute on function public.belvloer_hulp(uuid, uuid, text), public.belvloer_hulp_afhandelen(uuid, text) to authenticated;

-- zelfde naam = bestaande job krijgt het nieuwe schema (elk uur om :17)
select cron.schedule('reachconnect-belvloer-opruimen', '17 * * * *', $c$select public.belvloer_opruimen()$c$);

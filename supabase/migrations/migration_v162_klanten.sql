-- v162 (2026-12-01): klanten bijhouden in ReachConnect (alleen admin ziet ze).
-- Aanleiding: Janssen Keukens was klant van ProSell (deal buiten ReachConnect)
-- maar stond nog open in de bellijst; Omar belde hem.
-- Regel: een lead die past bij een klant krijgt leads.klant_id en komt nooit
-- meer in de belwachtrij. Bellers zien alleen "Bestaande klant", geen details.

-- 1. Bedrijfsnaam normaliseren (zonder rechtsvorm, & = en, alleen a-z0-9).
create or replace function public.norm_bedrijf(p text)
returns text language sql immutable as $$
  select case when length(t) >= 5 then t end
  from (
    select regexp_replace(
             regexp_replace(
               regexp_replace(lower(coalesce(p, '')), '&', ' en ', 'g'),
               '\m(b\.?\s?v\.?|v\.?o\.?f\.?|n\.?v\.?|holding)(?=\s|$)', ' ', 'g'),
             '[^a-z0-9]', '', 'g') as t
  ) x
$$;

-- 2. Tabel klanten. RLS: alleen admin, alles.
create table if not exists public.klanten (
  id             uuid primary key default gen_random_uuid(),
  naam           text not null,
  bedrijf        text,
  contactpersoon text,
  email          text,
  telefoon       text,
  website        text,
  status         text not null default 'actief'
                 check (status in ('onboarding','actief','recurring','gepauzeerd','voormalig')),
  diensten       text[] not null default '{}',
  samenwerking   text,
  mrr            numeric(10,2),
  notitie        text,
  campaign_id    uuid references public.campaigns(id) on delete set null,
  bron           text not null default 'admin' check (bron in ('notion','admin','beller')),
  notion_url     text unique,
  gemeld_door    uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
alter table public.klanten enable row level security;
drop policy if exists klanten_admin on public.klanten;
create policy klanten_admin on public.klanten for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
revoke all on public.klanten from anon;

-- 3. Koppeling op leads.
alter table public.leads add column if not exists klant_id uuid
  references public.klanten(id) on delete set null;
create index if not exists leads_klant_id_idx on public.leads(klant_id) where klant_id is not null;

-- 4. Zoek de klant bij leadgegevens. Voormalige klanten tellen niet mee.
create or replace function public.klant_match(p_naam text, p_tel text, p_email text, p_web text)
returns uuid language sql stable security definer set search_path = public as $$
  select k.id from public.klanten k
  where k.status <> 'voormalig' and (
       (public.norm_telefoon(p_tel) is not null and public.norm_telefoon(k.telefoon) = public.norm_telefoon(p_tel))
    or (public.norm_email(p_email) is not null and public.norm_email(k.email) = public.norm_email(p_email))
    or (public.norm_domein(p_web) is not null and public.norm_domein(k.website) = public.norm_domein(p_web))
    or (public.norm_bedrijf(p_naam) is not null and public.norm_bedrijf(p_naam) in
         (public.norm_bedrijf(k.naam), public.norm_bedrijf(k.bedrijf)))
  )
  order by k.created_at
  limit 1
$$;
revoke execute on function public.klant_match(text,text,text,text) from anon, public;

-- 5. Nieuwe of gewijzigde lead: koppel als hij past. Bestaande koppeling blijft.
create or replace function public.leads_klant_koppelen()
returns trigger language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if public.lead_is_recruitment(new.lead_list_id) then return new; end if;
  v := public.klant_match(new.name, new.phone, new.email, new.website);
  if v is not null then new.klant_id := v; end if;
  return new;
end $$;
drop trigger if exists tr_leads_klant_koppelen on public.leads;
create trigger tr_leads_klant_koppelen
  before insert or update of name, phone, email, website on public.leads
  for each row execute function public.leads_klant_koppelen();

-- 6. Klant toegevoegd of gewijzigd: koppel alle passende leads opnieuw.
create or replace function public.klanten_leads_bijwerken()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform set_config('leadgen.systeem', '1', true);
  if tg_op = 'UPDATE' then
    new.updated_at := now();
    update public.leads set klant_id = null where klant_id = new.id;
  end if;
  if new.status <> 'voormalig' then
    update public.leads l set klant_id = new.id
    where l.klant_id is null and l.deleted_at is null
      and not public.lead_is_recruitment(l.lead_list_id)
      and (
           (public.norm_telefoon(new.telefoon) is not null and public.norm_telefoon(l.phone) = public.norm_telefoon(new.telefoon))
        or (public.norm_email(new.email) is not null and public.norm_email(l.email) = public.norm_email(new.email))
        or (public.norm_domein(new.website) is not null and public.norm_domein(l.website) = public.norm_domein(new.website))
        or (public.norm_bedrijf(l.name) is not null and public.norm_bedrijf(l.name) in
             (public.norm_bedrijf(new.naam), public.norm_bedrijf(new.bedrijf)))
      );
  end if;
  perform set_config('leadgen.systeem', '', true);
  return new;
end $$;
drop trigger if exists tr_klanten_leads_ins on public.klanten;
create trigger tr_klanten_leads_ins after insert on public.klanten
  for each row execute function public.klanten_leads_bijwerken();
drop trigger if exists tr_klanten_leads_upd on public.klanten;
create trigger tr_klanten_leads_upd before update on public.klanten
  for each row execute function public.klanten_leads_bijwerken();

-- 7. Beller meldt "Is al klant": maakt (of vindt) de klant en koppelt de lead.
create or replace function public.lead_is_klant(p_lead uuid, p_notitie text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_lead public.leads;
  v_campaign uuid;
  v_klant uuid;
  v_naam text;
begin
  select * into v_lead from public.leads where id = p_lead and deleted_at is null;
  if v_lead.id is null then raise exception 'Lead niet gevonden'; end if;
  if not (
    public.is_admin()
    or v_lead.lead_list_id = any (public.my_list_ids())
    or v_lead.lead_list_id = any (public.my_managed_list_ids())
    or v_lead.assigned_to = auth.uid()
  ) then
    raise exception 'Geen toegang tot deze lead';
  end if;

  select campaign_id into v_campaign from public.lead_lists where id = v_lead.lead_list_id;
  select full_name into v_naam from public.profiles where id = auth.uid();

  v_klant := public.klant_match(v_lead.name, v_lead.phone, v_lead.email, v_lead.website);
  if v_klant is null then
    insert into public.klanten (naam, contactpersoon, email, telefoon, website, status,
                                campaign_id, bron, gemeld_door, notitie)
    values (coalesce(nullif(trim(v_lead.name), ''), 'Onbekend'), v_lead.contact_person,
            v_lead.email, v_lead.phone, v_lead.website, 'actief', v_campaign, 'beller',
            auth.uid(), nullif(trim(p_notitie), ''))
    returning id into v_klant;
  end if;

  perform set_config('leadgen.systeem', '1', true);
  update public.leads set klant_id = v_klant, locked_by = null, locked_at = null
   where id = p_lead;
  perform set_config('leadgen.systeem', '', true);

  insert into public.notifications (profile_id, actor_id, lead_id, type, title, body)
  select p.id, auth.uid(), p_lead, 'klant_gemeld',
         'Bestaande klant gemeld: ' || coalesce(v_lead.name, ''),
         coalesce(v_naam, 'Een beller') || ' meldt dat dit al een klant is.'
         || coalesce(' Notitie: ' || nullif(trim(p_notitie), ''), '')
  from public.profiles p
  where p.role = 'admin' and p.deleted_at is null and coalesce(p.is_active, true)
    and p.id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);

  return v_klant;
end $$;
revoke execute on function public.lead_is_klant(uuid, text) from anon, public;
grant execute on function public.lead_is_klant(uuid, text) to authenticated;

-- 8. Belwachtrij slaat klanten over.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.claim_next_lead(uuid,integer)'::regprocedure);
  if position('l.klant_id IS NULL' in d) = 0 then
    d := replace(d, 'AND l.deleted_at IS NULL', E'AND l.deleted_at IS NULL\n    AND l.klant_id IS NULL');
    execute d;
  end if;
end $$;

-- v162b: klant_match en de triggerfuncties niet direct aanroepbaar
-- (anders kan een ingelogde gebruiker testen of een bedrijf klant is).
revoke execute on function public.klant_match(text,text,text,text) from authenticated;
revoke execute on function public.klanten_leads_bijwerken() from anon, public, authenticated;
revoke execute on function public.leads_klant_koppelen() from anon, public, authenticated;

-- v162c: een klant-lead is ALLEEN zichtbaar en aan te passen voor admin.
-- Import door een niet-admin: een rij die bij een klant past wordt overgeslagen
-- (anders faalt insert().select() op de hele batch door RLS).
alter policy leads_select on public.leads using (
  (NOT (organization_id IS DISTINCT FROM (SELECT my_org_id())))
  AND (klant_id IS NULL OR (SELECT is_admin()))
  AND ((SELECT is_admin())
    OR (assigned_to = (SELECT auth.uid()))
    OR (created_by = (SELECT auth.uid()))
    OR (appointment_by = (SELECT auth.uid()))
    OR (lead_list_id = ANY ((SELECT my_managed_list_ids())::uuid[]))
    OR ((lead_list_id = ANY ((SELECT my_list_ids())::uuid[]))
        AND ((NOT (lead_list_id = ANY ((SELECT am_list_ids())::uuid[]))) OR (assigned_to IS NULL))))
);
alter policy leads_update on public.leads using (
  (NOT (organization_id IS DISTINCT FROM (SELECT my_org_id())))
  AND (klant_id IS NULL OR (SELECT is_admin()))
  AND ((SELECT is_admin())
    OR (assigned_to = (SELECT auth.uid()))
    OR (created_by = (SELECT auth.uid()))
    OR (lead_list_id = ANY ((SELECT my_managed_list_ids())::uuid[]))
    OR ((lead_list_id = ANY ((SELECT my_list_ids())::uuid[]))
        AND ((NOT (lead_list_id = ANY ((SELECT am_list_ids())::uuid[]))) OR (assigned_to IS NULL))))
);

create or replace function public.leads_klant_koppelen()
returns trigger language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if public.lead_is_recruitment(new.lead_list_id) then return new; end if;
  v := public.klant_match(new.name, new.phone, new.email, new.website);
  if v is not null then
    if tg_op = 'INSERT' and auth.uid() is not null and not public.is_admin() then
      return null;
    end if;
    new.klant_id := v;
  end if;
  return new;
end $$;
revoke execute on function public.leads_klant_koppelen() from anon, public, authenticated;

-- v162d: geen knop "Is al klant" voor bellers; klanten zet je alleen in
-- Admin > Klanten. lead_is_klant is voor niemand meer aanroepbaar.
revoke execute on function public.lead_is_klant(uuid, text) from authenticated, anon, public;

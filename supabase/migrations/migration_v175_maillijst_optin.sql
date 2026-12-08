-- v175 (2026-12-08): opt-in voor de mail + maillijst als aparte soort lijst.
-- Per project aan te zetten (campaigns.mail_optin_enabled). In het belscherm
-- klikt de beller "OPT-IN MAIL" als de klant zegt dat mailen mag. Een KOPIE van
-- de lead gaat dan naar de lijst "Maillijst" van het project
-- (lead_lists.soort = 'mail'). De lead zelf blijft in zijn bellijst.
-- Toegepast op Supabase op 08-12-2026 (in twee stappen: kolommen, functies).

-- 1. Kolommen
set local lock_timeout = '5s';
alter table public.lead_lists add column if not exists soort text not null default 'bel';
alter table public.lead_lists drop constraint if exists lead_lists_soort_check;
alter table public.lead_lists add constraint lead_lists_soort_check check (soort in ('bel','mail'));
alter table public.campaigns add column if not exists mail_optin_enabled boolean not null default false;
alter table public.leads
  add column if not exists mail_opt_in_at timestamptz,
  add column if not exists mail_opt_in_by uuid,
  add column if not exists kopie_van uuid;
comment on column public.lead_lists.soort is 'v175: bel = gewone bellijst, mail = maillijst (wordt nooit gebeld, claim_next_lead slaat hem over)';
comment on column public.leads.mail_opt_in_at is 'v175: toestemming om te MAILEN (los van opt_in_at, dat over bellen gaat)';
comment on column public.leads.kopie_van is 'v175: lead in een maillijst is een kopie van deze lead';
create index if not exists leads_kopie_van_idx on public.leads (kopie_van) where kopie_van is not null;

-- 2. Opt-in vastleggen: kopie in de maillijst van het project.
--    Zelfde toegangsregel als lead_naar_kwartaal. Bestaat de kopie al, dan
--    worden alleen e-mail en contactpersoon bijgewerkt.
create or replace function public.lead_opt_in_mail(p_lead uuid, p_email text, p_contact text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_lead public.leads;
  v_lijst public.lead_lists;
  v_aan boolean;
  v_email text := lower(trim(coalesce(p_email, '')));
  v_contact text := nullif(trim(coalesce(p_contact, '')), '');
  v_naam text;
  v_doel uuid;
  v_doelnaam text;
  v_kopie public.leads;
  v_recent int;
  v_vlag text := current_setting('leadgen.systeem', true);
  v_noot text;
begin
  if auth.uid() is null then
    raise exception 'Niet ingelogd' using errcode = '42501';
  end if;
  if v_email !~* '^[^[:space:]@<>()",;:]+@[^[:space:]@<>()",;:]+\.[a-z]{2,}$' or length(v_email) > 254 then
    raise exception 'Vul een geldig e-mailadres in' using errcode = '22023';
  end if;

  select * into v_lead from public.leads l
  where l.id = p_lead
    and l.deleted_at is null
    and (
      public.is_admin()
      or l.assigned_to = auth.uid()
      or l.locked_by = auth.uid()
      or l.lead_list_id = any (public.my_list_ids())
      or l.lead_list_id = any (public.my_managed_list_ids())
    );
  if v_lead.id is null then
    raise exception 'Lead niet gevonden of geen toegang' using errcode = '42501';
  end if;
  if v_lead.afgemeld_at is not null then
    raise exception 'Deze lead is afgemeld. Opt-in kan niet.' using errcode = '22023';
  end if;

  select * into v_lijst from public.lead_lists where id = v_lead.lead_list_id;
  if v_lijst.campaign_id is null then
    raise exception 'Deze lead hoort niet bij een project' using errcode = '22023';
  end if;
  if v_lijst.soort = 'mail' then
    raise exception 'Deze lead staat al in een maillijst' using errcode = '22023';
  end if;
  select mail_optin_enabled into v_aan from public.campaigns where id = v_lijst.campaign_id;
  if not coalesce(v_aan, false) then
    raise exception 'Opt-in voor de mail staat niet aan voor dit project' using errcode = '22023';
  end if;

  -- Rem: max 200 per uur per medewerker
  select count(*) into v_recent from public.leads
  where mail_opt_in_by = auth.uid() and kopie_van is not null and mail_opt_in_at > now() - interval '1 hour';
  if v_recent >= 200 then
    raise exception 'Te veel opt-ins in een uur. Probeer het later opnieuw.' using errcode = '22023';
  end if;

  select coalesce(nullif(trim(full_name), ''), 'een medewerker') into v_naam from public.profiles where id = auth.uid();

  -- Maillijst van het project zoeken of aanmaken
  perform pg_advisory_xact_lock(hashtext('maillijst:' || v_lijst.campaign_id));
  select id, name into v_doel, v_doelnaam from public.lead_lists
  where campaign_id = v_lijst.campaign_id and soort = 'mail' and deleted_at is null
  order by created_at limit 1;
  if v_doel is null then
    insert into public.lead_lists (name, description, campaign_id, organization_id, soort)
    values ('Maillijst', 'Automatisch: leads met opt-in voor de mail. Dit is geen bellijst.',
            v_lijst.campaign_id, v_lijst.organization_id, 'mail')
    returning id, name into v_doel, v_doelnaam;
  end if;

  select * into v_kopie from public.leads
  where kopie_van = v_lead.id and lead_list_id = v_doel and deleted_at is null
  limit 1;

  if v_kopie.id is not null then
    perform set_config('leadgen.systeem', '1', true);
    update public.leads set email = v_email, contact_person = coalesce(v_contact, contact_person), updated_at = now()
    where id = v_kopie.id;
    perform set_config('leadgen.systeem', coalesce(v_vlag, ''), true);
    return jsonb_build_object('list_id', v_doel, 'list_name', v_doelnaam, 'lead_id', v_kopie.id, 'bestond', true);
  end if;

  v_noot := '[Opt-in voor mail op ' || to_char(now() at time zone 'Europe/Amsterdam', 'DD-MM-YYYY HH24:MI')
            || ', aan de telefoon gegeven aan ' || v_naam || ']';

  -- Geen systeemvlag bij de insert: de controle op de afmeldlijst moet draaien.
  insert into public.leads (lead_list_id, organization_id, name, phone, email, contact_person, "function",
      website, city, address, house_number, postal_code, lead_source, status, notes,
      mail_opt_in_at, mail_opt_in_by, kopie_van)
  values (v_doel, v_lead.organization_id, v_lead.name, v_lead.phone, v_email,
      coalesce(v_contact, v_lead.contact_person), v_lead."function",
      v_lead.website, v_lead.city, v_lead.address, v_lead.house_number, v_lead.postal_code,
      v_lead.lead_source, 'mailen', v_noot, now(), auth.uid(), v_lead.id)
  returning * into v_kopie;

  if v_kopie.id is null then
    raise exception 'Deze lead kan niet in de maillijst (bestaande klant).' using errcode = '22023';
  end if;
  if v_kopie.afgemeld_at is not null then
    raise exception 'Dit e-mailadres of nummer staat op de afmeldlijst. Opt-in kan niet.' using errcode = '22023';
  end if;

  -- Op de lead in de bellijst alleen vastleggen dat er opt-in is.
  perform set_config('leadgen.systeem', '1', true);
  update public.leads set mail_opt_in_at = now(), mail_opt_in_by = auth.uid() where id = v_lead.id;
  perform set_config('leadgen.systeem', coalesce(v_vlag, ''), true);

  return jsonb_build_object('list_id', v_doel, 'list_name', v_doelnaam, 'lead_id', v_kopie.id, 'bestond', false);
end;
$$;

revoke all on function public.lead_opt_in_mail(uuid, text, text) from public, anon;
grant execute on function public.lead_opt_in_mail(uuid, text, text) to authenticated;

-- 3. claim_next_lead: identiek aan v174, met een regel erbij: een maillijst
--    geeft nooit een lead terug. In de functie van v174:
--      DECLARE ... v_soort text := 'bel';
--      SELECT ..., coalesce(ll.soort, 'bel') INTO ..., v_soort FROM public.lead_lists ll ...
--      IF v_soort = 'mail' THEN RETURN; END IF;
--    De volledige functie staat live in de database (toegepast 08-12-2026);
--    bij een volgende wijziging van claim_next_lead: begin vanaf
--    pg_get_functiondef('public.claim_next_lead(uuid,integer)'::regprocedure).

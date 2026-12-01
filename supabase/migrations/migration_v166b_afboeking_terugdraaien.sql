-- v166b (TOEGEPAST 01-12-2026 via MCP): "Ongedaan maken" na een snelle afboeking in het belscherm.
-- Vervangt het concept uit v150b (nooit toegepast). Verschil: de database
-- controleert nu zelf wat er terug mag, zodat een beller via deze functie
-- nooit een lead op deal/afspraak/blacklist kan zetten.
--
-- Regels:
--  1. Alleen je EIGEN afboeking, max 3 minuten oud.
--  2. Alleen geen_gehoor, verkeerd_nummer, onjuiste_timing en geen_interesse
--     (de 1-klik knoppen). Blacklist, afspraak en deal kunnen NIET terug.
--  3. Het moet de laatste call_log van die lead zijn, en de lead moet nog op
--     die status staan (bij geen gehoor mag ook 'cold'). Heeft iemand anders
--     er intussen iets mee gedaan, dan weigert hij.
--  4. De oude status moet een gewone tussenstatus zijn (geen resultaat).
--  5. contact_attempts en geen_gehoor_reeks kunnen alleen omlaag naar de oude
--     waarde, nooit hoger dan nu.
-- Daarna: lead weer op slot bij de beller (call_status calling), call_log weg.

create or replace function public.afboeking_terugdraaien(p_call_log uuid, p_lead jsonb)
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare
  v_log public.call_logs;
  v_lead public.leads;
  v_oud_status text := nullif(p_lead->>'status', '');
  v_eigenaar uuid;
begin
  select * into v_log from public.call_logs where id = p_call_log;
  if v_log.id is null or v_log.agent_id is distinct from auth.uid() then
    raise exception 'Deze afboeking kun je niet terugdraaien.' using errcode = '42501';
  end if;
  if v_log.disposed_at < now() - interval '3 minutes' then
    raise exception 'Te laat om terug te draaien (max 3 minuten).' using errcode = '42501';
  end if;
  if v_log.disposition not in ('geen_gehoor', 'verkeerd_nummer', 'onjuiste_timing', 'geen_interesse') then
    raise exception 'Deze afboeking kun je niet terugdraaien.' using errcode = '42501';
  end if;
  if exists (select 1 from public.call_logs c where c.lead_id = v_log.lead_id
             and c.id <> v_log.id and c.disposed_at > v_log.disposed_at) then
    raise exception 'Er is intussen al iets anders met deze lead gedaan.' using errcode = '42501';
  end if;

  select * into v_lead from public.leads where id = v_log.lead_id for update;
  if v_lead.id is null then
    raise exception 'Lead niet gevonden.' using errcode = '42501';
  end if;
  if not (v_lead.status = v_log.disposition or (v_log.disposition = 'geen_gehoor' and v_lead.status = 'cold')) then
    raise exception 'Er is intussen al iets anders met deze lead gedaan.' using errcode = '42501';
  end if;
  if v_oud_status is null or v_oud_status not in (
    'new', 'later_bellen', 'mailen', 'voicemail', 'terugbelafspraak', 'geen_gehoor',
    'verkeerd_nummer', 'geen_interesse', 'onjuiste_timing', 'cold', 'offerte_verzonden',
    'gebeld', 'mail_verstuurd', 'mail_gepland'
  ) then
    raise exception 'Deze afboeking kun je niet terugdraaien.' using errcode = '42501';
  end if;

  -- eigenaar: alleen terug naar jezelf of naar wie hem nu heeft
  v_eigenaar := nullif(p_lead->>'assigned_to', '')::uuid;
  if v_eigenaar is not null and v_eigenaar <> auth.uid() then
    v_eigenaar := v_lead.assigned_to;
  end if;

  perform set_config('leadgen.systeem', '1', true);
  update public.leads set
    status = v_oud_status,
    next_contact_date = nullif(p_lead->>'next_contact_date', '')::timestamptz,
    notes = coalesce(p_lead->>'notes', notes),
    assigned_to = v_eigenaar,
    contact_attempts = least(coalesce(contact_attempts, 0), greatest(0, coalesce((p_lead->>'contact_attempts')::int, 0))),
    geen_gehoor_reeks = least(coalesce(geen_gehoor_reeks, 0), greatest(0, coalesce((p_lead->>'geen_gehoor_reeks')::int, 0))),
    locked_by = auth.uid(), locked_at = now(), call_status = 'calling', updated_at = now()
  where id = v_log.lead_id;
  delete from public.call_logs where id = p_call_log;
  perform set_config('leadgen.systeem', '', true);
  return true;
end $$;

revoke all on function public.afboeking_terugdraaien(uuid, jsonb) from public, anon;
grant execute on function public.afboeking_terugdraaien(uuid, jsonb) to authenticated;

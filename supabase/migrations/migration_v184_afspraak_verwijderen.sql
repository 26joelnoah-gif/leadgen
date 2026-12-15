-- v184 (2026-12-15): een afspraak uit de agenda halen met keuze wat er met de
-- lead gebeurt. Toegepast in Supabase (v184 + v184b).
-- Was: de app zette de lead altijd op later_bellen, van niemand. In een project
-- zonder bord kreeg de eerste beller in de wachtrij hem dan (AA Elektroservice:
-- afspraak van Omar verwijderd, Lyos kreeg de lead).
-- p_reden: 'verwijderd' (alleen admin/manager) | 'afgezegd' | 'no_show'
--          (die twee mag ook de accountmanager van de afspraak).
-- p_naar:  'beller'  -> terug naar wie de afspraak maakte (appointment_by)
--          'persoon' -> naar een gekozen collega (p_persoon)
--          'lijst'   -> terug in de lijst, voor iedereen (het oude gedrag)
-- Bij 'beller' en 'persoon' wordt het een terugbelafspraak op naam (moment = nu),
-- omdat claim_next_lead alleen bij die status naar de eigenaar kijkt. Een eigen
-- terugbelafspraak staat bovenaan in de wachtrij van die beller.
drop function if exists public.afspraak_verwijderen(uuid, text, uuid);

create or replace function public.afspraak_verwijderen(p_lead uuid, p_naar text, p_persoon uuid default null, p_reden text default 'verwijderd')
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_rol text;
  v_naam text;
  v_lead public.leads;
  v_doel uuid;
  v_doel_naam text;
  v_wanneer text;
  v_regel text;
  v_titel text;
  v_tekst text;
  v_beheer boolean;
  v_vlag text := current_setting('leadgen.systeem', true);
begin
  select role, coalesce(nullif(trim(full_name), ''), 'een collega') into v_rol, v_naam
  from public.profiles
  where id = auth.uid() and deleted_at is null and coalesce(is_active, false);

  if v_rol is null then
    raise exception 'Je account is niet actief.' using errcode = '42501';
  end if;
  v_beheer := v_rol in ('admin', 'manager');

  if p_reden is null or p_reden not in ('verwijderd', 'afgezegd', 'no_show') then
    raise exception 'Onbekende reden.' using errcode = '22023';
  end if;
  if p_naar is null or p_naar not in ('beller', 'persoon', 'lijst') then
    raise exception 'Kies wat er met de lead moet gebeuren.' using errcode = '22023';
  end if;
  if p_reden = 'verwijderd' and not v_beheer then
    raise exception 'Alleen een admin of manager mag een afspraak verwijderen.' using errcode = '42501';
  end if;

  select * into v_lead from public.leads l
  where l.id = p_lead and l.deleted_at is null
    and (
      (v_beheer and (
        coalesce(public.is_admin(), false)
        or coalesce(l.lead_list_id = any (public.my_managed_list_ids()), false)
        or coalesce(l.lead_list_id = any (public.my_list_ids()), false)
      ))
      or l.assigned_to = auth.uid()
    )
  for update;

  if v_lead.id is null then
    raise exception 'Deze lead is niet gevonden of je mag hem niet aanpassen.' using errcode = '42501';
  end if;
  if v_lead.appointment_at is null then
    raise exception 'Deze lead heeft geen afspraak meer.' using errcode = '22023';
  end if;

  if p_naar = 'beller' then
    v_doel := v_lead.appointment_by;
  elsif p_naar = 'persoon' then
    v_doel := p_persoon;
  end if;

  if p_naar <> 'lijst' then
    select coalesce(nullif(trim(p.full_name), ''), 'een collega') into v_doel_naam
    from public.profiles p
    where p.id = v_doel and p.deleted_at is null and coalesce(p.is_active, false)
      and p.role not in ('planning', 'extern', 'aanbrenger')
      and p.organization_id is not distinct from v_lead.organization_id;
    if v_doel_naam is null then
      raise exception 'Deze persoon is niet (meer) actief. Kies iemand anders of zet de lead terug in de lijst.' using errcode = '22023';
    end if;
  end if;

  v_wanneer := to_char(v_lead.appointment_at at time zone 'Europe/Amsterdam', 'DD-MM-YYYY HH24:MI');

  v_regel := case p_reden
    when 'afgezegd' then 'Afspraak van ' || v_wanneer || ' afgezegd, gemeld door '
    when 'no_show' then 'No-show bij de afspraak van ' || v_wanneer || ', gemeld door '
    else 'Afspraak van ' || v_wanneer || ' verwijderd door ' end
    || v_naam || ' op ' || to_char(now() at time zone 'Europe/Amsterdam', 'DD-MM-YYYY')
    || case when v_doel is null then ', lead terug in de lijst'
            when p_reden = 'verwijderd' then ', terugbellen door ' || v_doel_naam
            else ', opnieuw inplannen door ' || v_doel_naam end;

  perform set_config('leadgen.systeem', '1', true);

  update public.leads l
     set appointment_at = null,
         status = case when v_doel is null then 'later_bellen' else 'terugbelafspraak' end,
         next_contact_date = now(),
         assigned_to = v_doel,
         locked_by = null, locked_at = null, call_status = 'available',
         appointment_outcome = null, appointment_outcome_at = null, appointment_outcome_by = null,
         voorrang_op = null, voorrang_door = null,
         updated_at = now(),
         notes = trim(both E'\n' from coalesce(l.notes, '') || E'\n' || '[' || v_regel || ']')
   where l.id = v_lead.id;

  if v_doel is not null and v_doel <> auth.uid() then
    v_titel := case p_reden when 'afgezegd' then 'Afspraak afgezegd: ' when 'no_show' then 'No-show: ' else 'Afspraak verwijderd: ' end
               || coalesce(v_lead.name, 'lead');
    v_tekst := case p_reden
      when 'afgezegd' then 'De afspraak van ' || v_wanneer || ' is afgezegd. Bel de klant om een nieuwe afspraak te plannen. De lead staat bovenaan bij jou.'
      when 'no_show' then 'De klant kwam niet op de afspraak van ' || v_wanneer || '. Bel de klant om een nieuwe afspraak te plannen. De lead staat bovenaan bij jou.'
      else v_naam || ' heeft de afspraak van ' || v_wanneer || ' verwijderd. De lead staat nu bij jou als terugbelafspraak.' end;
    insert into public.notifications (profile_id, actor_id, lead_id, type, title, body)
    values (v_doel, auth.uid(), v_lead.id, 'afspraak_' || p_reden, v_titel, v_tekst);
  end if;

  perform set_config('leadgen.systeem', coalesce(v_vlag, ''), true);

  return jsonb_build_object('naar', p_naar, 'persoon', v_doel, 'naam', v_doel_naam, 'reden', p_reden);
end $function$;

revoke all on function public.afspraak_verwijderen(uuid, text, uuid, text) from public, anon;
grant execute on function public.afspraak_verwijderen(uuid, text, uuid, text) to authenticated;

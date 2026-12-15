-- v180 (2026-12-10): notitie bij het afboeken gaat mee naar de kopie in de maillijst.
-- Flow: beller drukt OPT-IN MAIL (v175, kopie in "Maillijst"), boekt daarna af
-- (bv. geen interesse) en gaat door naar de volgende lead. De notitie van die
-- afboeking (call_logs.notes) komt nu ook onderaan de notitie van de kopie.
-- Alleen afboekingen tot 12 uur na de opt-in. Faalt nooit de afboeking zelf.

create or replace function public.optin_notitie_naar_maillijst()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_optin timestamptz;
  v_naam  text;
  v_vlag  text;
  v_regel text;
begin
  if new.lead_id is null or new.notes is null or btrim(new.notes) = '' then
    return new;
  end if;

  select mail_opt_in_at into v_optin
  from public.leads
  where id = new.lead_id and kopie_van is null;

  if v_optin is null
     or coalesce(new.created_at, now()) < v_optin - interval '5 minutes'
     or coalesce(new.created_at, now()) > v_optin + interval '12 hours' then
    return new;
  end if;

  select full_name into v_naam from public.profiles where id = new.agent_id;

  v_regel := '[Afgeboekt als ' || replace(coalesce(new.disposition, '?'), '_', ' ')
             || ' door ' || coalesce(v_naam, 'onbekend') || ' op '
             || to_char(coalesce(new.created_at, now()) at time zone 'Europe/Amsterdam', 'DD-MM-YYYY HH24:MI')
             || '] ' || btrim(new.notes);

  v_vlag := current_setting('leadgen.systeem', true);
  perform set_config('leadgen.systeem', '1', true);
  update public.leads k
     set notes = case when coalesce(k.notes, '') = '' then v_regel else k.notes || E'\n' || v_regel end,
         updated_at = now()
   where k.kopie_van = new.lead_id
     and k.deleted_at is null
     and k.lead_list_id in (select id from public.lead_lists where soort = 'mail');
  perform set_config('leadgen.systeem', coalesce(v_vlag, ''), true);

  return new;
exception when others then
  perform set_config('leadgen.systeem', coalesce(v_vlag, ''), true);
  return new;
end;
$$;

revoke all on function public.optin_notitie_naar_maillijst() from public, anon, authenticated;

drop trigger if exists tr_call_logs_optin_notitie on public.call_logs;
create trigger tr_call_logs_optin_notitie
  after insert on public.call_logs
  for each row execute function public.optin_notitie_naar_maillijst();

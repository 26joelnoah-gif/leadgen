-- v174 (2026-12-08): terugbelafspraak die niet is nagekomen terug in de lijst
-- zetten (admin/manager), met voorrang in projecten met "beste leads eerst".
-- Toegepast op Supabase op 08-12-2026 (in twee stappen: kolommen, functies).

-- 1. Kolommen
set local lock_timeout = '5s';
alter table public.leads
  add column if not exists voorrang_op timestamptz,
  add column if not exists voorrang_door uuid;
comment on column public.leads.voorrang_op is 'v174: terugbelafspraak door admin/manager terug in de lijst gezet; in projecten met queue_mode score krijgt hij voorrang in claim_next_lead';

-- 2. Terugzetten. Alleen actieve admin of manager; een manager alleen in zijn
--    eigen projecten. Alleen terugbelafspraken waarvan het moment voorbij is.
create or replace function public.terugbel_terug_in_lijst(p_leads uuid[])
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_n int := 0;
  v_rol text;
  v_naam text;
  v_vlag text := current_setting('leadgen.systeem', true);
begin
  select role, coalesce(nullif(trim(full_name), ''), 'een manager') into v_rol, v_naam
  from public.profiles
  where id = auth.uid() and deleted_at is null and coalesce(is_active, false);

  if coalesce(v_rol, '') not in ('admin', 'manager') then
    raise exception 'Alleen een admin of manager mag terugbelafspraken terugzetten.' using errcode = '42501';
  end if;
  if p_leads is null or coalesce(array_length(p_leads, 1), 0) = 0 then return 0; end if;
  if array_length(p_leads, 1) > 500 then
    raise exception 'Maximaal 500 leads per keer.' using errcode = '22023';
  end if;

  perform set_config('leadgen.systeem', '1', true);

  with kand as (
    select l.id, l.assigned_to as eigenaar, l.name
    from public.leads l
    where l.id = any (p_leads)
      and l.deleted_at is null
      and l.klant_id is null
      and l.status = 'terugbelafspraak'
      and (l.next_contact_date is null or l.next_contact_date <= now())
      and (
        coalesce(public.is_admin(), false)
        or coalesce(l.lead_list_id = any (public.my_managed_list_ids()), false)
      )
    for update of l skip locked
  ), upd as (
    update public.leads l
       set assigned_to = null, locked_by = null, locked_at = null, call_status = 'available',
           voorrang_op = now(), voorrang_door = auth.uid(),
           notes = trim(both E'\n' from coalesce(l.notes, '') || E'\n' ||
                   '[Terugbelafspraak niet nagekomen, terug in de lijst gezet door ' || v_naam || ' op '
                   || to_char(now() at time zone 'Europe/Amsterdam', 'DD-MM-YYYY') || ']')
      from kand where l.id = kand.id
    returning l.id
  ), meld as (
    insert into public.notifications (profile_id, actor_id, type, title, body)
    select k.eigenaar, auth.uid(), 'terugbel_terug_in_lijst',
           count(*) || case when count(*) = 1 then ' terugbelafspraak' else ' terugbelafspraken' end || ' van jou terug in de lijst',
           v_naam || ' heeft ze teruggezet omdat ze te laat waren. Een collega belt ze nu: '
             || left(string_agg(coalesce(k.name, 'Lead'), ', '), 300)
    from kand k
    join public.profiles p on p.id = k.eigenaar and p.deleted_at is null and coalesce(p.is_active, false)
    where k.eigenaar is not null and k.eigenaar <> auth.uid()
    group by k.eigenaar
    returning 1
  )
  select count(*) into v_n from upd;

  perform set_config('leadgen.systeem', coalesce(v_vlag, ''), true);
  return v_n;
end $$;

revoke all on function public.terugbel_terug_in_lijst(uuid[]) from public, anon;
grant execute on function public.terugbel_terug_in_lijst(uuid[]) to authenticated;

-- 3. claim_next_lead: identiek aan v162, met twee extra sorteerregels (v174)
--    direct na "eigen terugbelafspraak" en "eigen slot".
CREATE OR REPLACE FUNCTION public.claim_next_lead(p_list_id uuid, p_lock_minutes integer DEFAULT 10)
 RETURNS SETOF leads
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_lead public.leads;
  v_mode text := 'fifo';
  v_board boolean := false;
  v_doelgroep text;
  v_rvmodus text;
BEGIN
  IF NOT (
    public.is_admin()
    OR p_list_id = ANY (public.my_list_ids())
    OR p_list_id = ANY (public.my_managed_list_ids())
  ) THEN
    RETURN;
  END IF;

  SELECT coalesce(c.queue_mode, 'fifo'), coalesce(c.board_view_enabled, false), c.doelgroep, c.rechtsvorm_modus
    INTO v_mode, v_board, v_doelgroep, v_rvmodus
  FROM public.lead_lists ll
  LEFT JOIN public.campaigns c ON c.id = ll.campaign_id
  WHERE ll.id = p_list_id;

  SELECT * INTO v_lead
  FROM public.leads l
  WHERE l.lead_list_id = p_list_id
    AND l.deleted_at IS NULL
    AND l.klant_id IS NULL
    AND l.status NOT IN ('deal','afspraak_gemaakt','geen_interesse','verkeerd_nummer','cold','blacklist','monteur_ingepland','wil_annuleren','bruto_deal','mail_gepland','remote_thuis')
    AND coalesce(l.geen_gehoor_reeks, 0) < 5
    AND public.lead_belstatus_basis(l.afgemeld_at, l.opt_in_at, l.rechtsvorm, v_doelgroep, v_rvmodus) IN ('ok','kvk_check')
    AND (
      (l.status = 'terugbelafspraak' AND (l.next_contact_date IS NULL OR l.next_contact_date <= now()) AND (
        l.assigned_to = auth.uid()
        OR l.assigned_to IS NULL
        OR (NOT v_board AND l.next_contact_date IS NOT NULL AND l.next_contact_date <= now() - interval '24 hours')
      ))
      OR (l.status <> 'terugbelafspraak' AND (l.next_contact_date IS NULL OR l.next_contact_date <= now()))
    )
    AND (l.locked_by IS NULL OR l.locked_by = auth.uid())
    AND (NOT v_board OR l.assigned_to IS NULL OR l.assigned_to = auth.uid())
  ORDER BY
    (l.status = 'terugbelafspraak' AND l.assigned_to = auth.uid()) DESC,
    (l.locked_by = auth.uid()) DESC NULLS LAST,
    -- v174: terugbelafspraak die een admin/manager terug in de lijst zette gaat
    -- voor in projecten met "beste leads eerst" (oudste terugzetting eerst)
    (v_mode = 'score' AND l.voorrang_op IS NOT NULL AND l.status = 'terugbelafspraak' AND l.assigned_to IS NULL) DESC,
    CASE WHEN v_mode = 'score' AND l.status = 'terugbelafspraak' AND l.assigned_to IS NULL THEN l.voorrang_op END ASC NULLS LAST,
    (l.status NOT IN ('new','geen_gehoor','voicemail') AND l.next_contact_date IS NOT NULL) DESC,
    CASE WHEN l.status NOT IN ('new','geen_gehoor','voicemail') THEN l.next_contact_date END ASC NULLS LAST,
    (l.rechtsvorm IS NOT NULL AND l.rechtsvorm <> 'onbekend') DESC,
    CASE WHEN v_mode = 'score' THEN
      (CASE l.lead_source WHEN 'referral' THEN 15 WHEN 'linkedin' THEN 10 WHEN 'cold' THEN 5 ELSE 0 END)
      + (CASE WHEN l.decision_maker THEN 20 ELSE 0 END)
      + (CASE WHEN coalesce(trim(l.contact_person), '') <> '' THEN 15 ELSE 0 END)
      + (CASE WHEN coalesce(trim(l."function"), '') <> '' THEN 5 ELSE 0 END)
      + (CASE WHEN coalesce(trim(l.email), '') <> '' THEN 5 ELSE 0 END)
    ELSE 0 END DESC,
    CASE WHEN l.status IN ('geen_gehoor','voicemail') THEN coalesce(l.updated_at, l.created_at) ELSE l.created_at END ASC
  FOR UPDATE OF l SKIP LOCKED
  LIMIT 1;

  IF v_lead.id IS NULL THEN
    RETURN;
  END IF;

  UPDATE public.leads
  SET locked_by = auth.uid(), locked_at = now(), call_status = 'calling'
  WHERE id = v_lead.id
  RETURNING * INTO v_lead;

  RETURN NEXT v_lead;
END;
$function$;

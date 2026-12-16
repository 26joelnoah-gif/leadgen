-- v190 (2026-12-16): de teamteller van de belvloer toont afspraken van DEZE WEEK
-- (maandag 00:00 NL tot nu). belvloer_stand geeft daarvoor in 'teller' het veld
-- 'afspraken_week' erbij; 'afspraken' (vandaag) blijft, voor het teamdoel per dag.
-- De rest van de functie is ongewijzigd: we passen de bestaande definitie aan in
-- plaats van hem opnieuw uit te schrijven. Mag opnieuw gedraaid worden.
do $do$
declare d text; oud text := $o$'deals', count(*) filter (where cl.disposition in ('deal', 'bruto_deal')))$o$;
  nieuw text := $n$'deals', count(*) filter (where cl.disposition in ('deal', 'bruto_deal')),
           'afspraken_week', (select count(*) from public.call_logs c2 join public.lead_lists l2 on l2.id = c2.lead_list_id
                              where l2.campaign_id = p_campaign and c2.disposition = 'afspraak_gemaakt'
                                and coalesce(c2.source, '') <> 'am_release'
                                and c2.created_at >= date_trunc('week', now() at time zone 'Europe/Amsterdam') at time zone 'Europe/Amsterdam'))$n$;
begin
  d := pg_get_functiondef('public.belvloer_stand(uuid)'::regprocedure);
  if position('afspraken_week' in d) > 0 then return; end if;
  if position(oud in d) = 0 then raise exception 'belvloer_stand: de tellerregel is niet gevonden, niets aangepast'; end if;
  execute replace(d, oud, nieuw);
end $do$;

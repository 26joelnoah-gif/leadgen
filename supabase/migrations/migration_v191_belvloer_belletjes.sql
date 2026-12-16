-- v191 (2026-12-16): belvloer-feed toont ook belletjes.
-- 1. Per beller bij elke 10 belletjes van vandaag: "Lyos +10 belletjes · 30 vandaag".
-- 2. Voor het team bij elke 50 belletjes van vandaag: "Team: 150 belletjes vandaag".
-- Besluit Noah (16-12), bewust een uitzondering op "geen cijfers per persoon".
-- Belletje = call_log zonder source (geen bord/offerte) en niet 'teruggezet',
-- zelfde regel als de teamteller in belvloer_stand.
-- De tekst staat volledig in de rij (met voornaam), zodat een oud tabblad hem
-- ook leesbaar toont.

alter table public.belvloer_berichten drop constraint belvloer_berichten_soort_check;
alter table public.belvloer_berichten add constraint belvloer_berichten_soort_check
  check (soort in ('chat', 'tip', 'afspraak', 'deal', 'doel', 'blok', 'blok_klaar', 'hulp', 'belletjes', 'team_belletjes'));

create or replace function public.belvloer_bij_afboeking()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare v_camp uuid; v_doel int; v_n int; v_team int; v_eigen int; v_m int; v_tekst text; v_naam text;
  v_dag timestamptz := date_trunc('day', now() at time zone 'Europe/Amsterdam') at time zone 'Europe/Amsterdam';
begin
  begin
    if coalesce(new.source, '') = 'am_release' or new.disposition = 'teruggezet' then
      return new;
    end if;
    select c.id, c.belvloer_dagdoel into v_camp, v_doel
    from public.lead_lists ll join public.campaigns c on c.id = ll.campaign_id
    where ll.id = new.lead_list_id and c.belvloer_enabled and c.deleted_at is null
      and coalesce(c.type, 'sales') not in ('recruitment');
    if v_camp is null then return new; end if;

    -- belletjes: per beller elke 10, team elke 50
    if coalesce(new.source, '') = '' and new.agent_id is not null then
      select count(*), count(*) filter (where cl.agent_id = new.agent_id) into v_team, v_eigen
      from public.call_logs cl join public.lead_lists ll on ll.id = cl.lead_list_id
      where ll.campaign_id = v_camp and cl.created_at >= v_dag
        and coalesce(cl.source, '') = '' and cl.disposition <> 'teruggezet';

      if v_eigen > 0 and v_eigen % 10 = 0 then
        select coalesce(nullif(split_part(trim(full_name), ' ', 1), ''), 'Collega') into v_naam from public.profiles where id = new.agent_id;
        v_tekst := coalesce(v_naam, 'Collega') || ' +10 belletjes · ' || v_eigen || ' vandaag';
        -- niet dubbel na "ongedaan maken" en opnieuw afboeken
        if not exists (select 1 from public.belvloer_berichten b
                       where b.campaign_id = v_camp and b.soort = 'belletjes' and b.profile_id = new.agent_id
                         and b.tekst = v_tekst and b.created_at >= v_dag) then
          insert into public.belvloer_berichten (campaign_id, profile_id, soort, tekst)
          values (v_camp, new.agent_id, 'belletjes', v_tekst);
        end if;
      end if;

      -- team: twee bellers kunnen tegelijk afboeken en zo precies 50 overslaan,
      -- daarom "net over een vijftigtal heen" in plaats van "precies 50"
      v_m := (v_team / 50) * 50;
      if v_m > 0 and v_team - v_m < 5 then
        v_tekst := 'Team: ' || v_m || ' belletjes vandaag';
        if not exists (select 1 from public.belvloer_berichten b
                       where b.campaign_id = v_camp and b.soort = 'team_belletjes'
                         and b.tekst = v_tekst and b.created_at >= v_dag) then
          insert into public.belvloer_berichten (campaign_id, soort, tekst) values (v_camp, 'team_belletjes', v_tekst);
        end if;
      end if;
    end if;

    -- afspraak of deal (ongewijzigd uit v186)
    if new.disposition in ('afspraak_gemaakt', 'deal', 'bruto_deal') then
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
    end if;
  exception when others then
    null; -- een fout hier mag een afboeking nooit tegenhouden
  end;
  return new;
end $f$;

revoke all on function public.belvloer_bij_afboeking() from public, anon, authenticated;

-- v192 (zelfde dag, toegepast): een afspraak- of dealregel krijgt in tekst het
-- nummer van het team deze week ("Nummer 4 van het team deze week" op het
-- kaartje in de feed). De bestaande definitie wordt aangepast; mag opnieuw draaien.
do $do$
declare d text;
  oud text := $o$insert into public.belvloer_berichten (campaign_id, profile_id, soort)
      values (v_camp, new.agent_id, case when new.disposition = 'afspraak_gemaakt' then 'afspraak' else 'deal' end);$o$;
  nieuw text := $n$insert into public.belvloer_berichten (campaign_id, profile_id, soort, tekst)
      values (v_camp, new.agent_id, case when new.disposition = 'afspraak_gemaakt' then 'afspraak' else 'deal' end,
              (select count(*)::text from public.call_logs c2 join public.lead_lists l2 on l2.id = c2.lead_list_id
               where l2.campaign_id = v_camp and coalesce(c2.source, '') <> 'am_release'
                 and c2.created_at >= date_trunc('week', now() at time zone 'Europe/Amsterdam') at time zone 'Europe/Amsterdam'
                 and case when new.disposition = 'afspraak_gemaakt' then c2.disposition = 'afspraak_gemaakt'
                          else c2.disposition in ('deal', 'bruto_deal') end));$n$;
begin
  d := pg_get_functiondef('public.belvloer_bij_afboeking()'::regprocedure);
  if position('l2.campaign_id = v_camp' in d) > 0 then return; end if;
  if position(oud in d) = 0 then raise exception 'belvloer_bij_afboeking: de regel voor afspraak/deal is niet gevonden, niets aangepast'; end if;
  execute replace(d, oud, nieuw);
end $do$;

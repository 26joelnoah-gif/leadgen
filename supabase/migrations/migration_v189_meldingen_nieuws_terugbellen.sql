-- v189 (2026-12-16): meldingen in het belletje voor
-- 1. een nieuw gepubliceerd nieuwsbericht (iedereen in de organisatie van de
--    schrijver, behalve planning/extern/aanbrenger en de schrijver zelf);
-- 2. een terugbelafspraak, 5 minuten van tevoren (de eigenaar van de lead).
-- Het belletje (NotificationBell) toont elke rij uit public.notifications en
-- geeft live een pop-up, dus een nieuwe soort melding = alleen een rij schrijven.

-- 1. Nieuws ------------------------------------------------------------------
alter table public.news_items add column if not exists gemeld_at timestamptz;
-- wat er al stond melden we niet achteraf
update public.news_items set gemeld_at = now() where gemeld_at is null and is_published;

create or replace function public.nieuws_melden()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare v_org uuid;
begin
  if not new.is_published or new.gemeld_at is not null then return new; end if;
  new.gemeld_at := now();
  begin
    select organization_id into v_org from public.profiles where id = new.created_by;
    insert into public.notifications (profile_id, actor_id, type, title, body)
    select p.id, new.created_by, 'nieuws', 'Nieuws: ' || left(new.title, 120), left(new.body, 200)
    from public.profiles p
    where p.deleted_at is null and coalesce(p.is_active, false)
      and p.role not in ('planning', 'extern', 'aanbrenger')
      and p.organization_id is not distinct from v_org
      and p.id is distinct from new.created_by;
  exception when others then
    null; -- een melding mag het plaatsen van nieuws nooit tegenhouden
  end;
  return new;
end $f$;

create trigger tr_news_items_melden before insert or update of is_published on public.news_items
  for each row execute function public.nieuws_melden();

-- 2. Terugbelafspraak, 5 minuten vooraf ---------------------------------------
-- Eigen logtabel: we schrijven NIET in leads (dat raakt de lock-, eigenaar- en
-- agenda-triggers). 1 melding per lead + moment; verzet = nieuwe melding.
create table if not exists public.terugbel_herinneringen (
  lead_id uuid not null,
  moment timestamptz not null,
  profile_id uuid not null,
  verstuurd_at timestamptz not null default now(),
  primary key (lead_id, moment)
);
alter table public.terugbel_herinneringen enable row level security; -- geen policies: alleen de functie
revoke all on public.terugbel_herinneringen from anon, authenticated, public;

create or replace function public.terugbel_herinneren()
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare v_n int := 0;
begin
  with kandidaten as (
    select l.id, l.next_contact_date, l.assigned_to, l.name, l.contact_person
    from public.leads l
    join public.profiles p on p.id = l.assigned_to and p.deleted_at is null and coalesce(p.is_active, false)
    where l.status = 'terugbelafspraak' and l.deleted_at is null and l.klant_id is null
      and l.next_contact_date > now() and l.next_contact_date <= now() + interval '5 minutes 30 seconds'
  ), nieuw as (
    insert into public.terugbel_herinneringen (lead_id, moment, profile_id)
    select id, next_contact_date, assigned_to from kandidaten
    on conflict do nothing
    returning lead_id
  ), ins as (
    insert into public.notifications (profile_id, lead_id, type, title, body)
    select k.assigned_to, k.id, 'terugbel_herinnering',
           'Terugbellen om ' || to_char(k.next_contact_date at time zone 'Europe/Amsterdam', 'HH24:MI') || ': ' || coalesce(nullif(trim(k.name), ''), 'lead'),
           case when nullif(trim(k.contact_person), '') is not null then 'Contactpersoon: ' || trim(k.contact_person) || '. ' else '' end
             || 'Open Terugbellen om hem te bellen.'
    from kandidaten k join nieuw n on n.lead_id = k.id
    returning 1
  )
  select count(*) into v_n from ins;
  delete from public.terugbel_herinneringen where verstuurd_at < now() - interval '7 days';
  return v_n;
end $f$;

revoke all on function public.nieuws_melden(), public.terugbel_herinneren() from public, anon, authenticated;

select cron.schedule('reachconnect-terugbel-herinneren', '* * * * *', $c$select public.terugbel_herinneren()$c$);

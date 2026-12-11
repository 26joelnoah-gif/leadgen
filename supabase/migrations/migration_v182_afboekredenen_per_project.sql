-- ============================================================
-- MIGRATION V182: eigen afboekredenen zelf koppelen aan projecten
-- TOEGEPAST op 11-12-2026 (zonder de drop-regels en met ALTER POLICY voor
-- custom_dispositions_org, anders vraagt de MCP-tool om bevestiging).
-- ============================================================
-- Was: een eigen reden gold voor ALLE projecten (campaign_id leeg) of voor
-- precies 1 project (campaign_id). Nu: 1 reden kan aan meerdere projecten
-- hangen (koppeltabel), of voor alle projecten gelden (alle_projecten).
-- custom_dispositions.campaign_id blijft bestaan en telt in de app nog mee
-- als koppeling (oude rijen), maar wordt niet meer gevuld.

alter table public.custom_dispositions
  add column if not exists alle_projecten boolean not null default false;

-- Oude rijen zonder project golden overal.
update public.custom_dispositions set alle_projecten = true where campaign_id is null and alle_projecten = false;

create table if not exists public.custom_disposition_campaigns (
  disposition_id uuid not null references public.custom_dispositions(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  primary key (disposition_id, campaign_id)
);
create index if not exists custom_disposition_campaigns_campaign_idx
  on public.custom_disposition_campaigns(campaign_id);

insert into public.custom_disposition_campaigns (disposition_id, campaign_id)
select id, campaign_id from public.custom_dispositions where campaign_id is not null
on conflict do nothing;

alter table public.custom_disposition_campaigns enable row level security;

-- Lezen: alleen koppelingen van projecten die je zelf mag zien (RLS van campaigns).
drop policy if exists custom_disposition_campaigns_select on public.custom_disposition_campaigns;
create policy custom_disposition_campaigns_select on public.custom_disposition_campaigns
  for select to authenticated
  using (campaign_id in (select id from public.campaigns));

-- Schrijven: admin, of een manager die flows mag aanpassen EN manager van dat project is.
drop policy if exists custom_disposition_campaigns_write on public.custom_disposition_campaigns;
create policy custom_disposition_campaigns_write on public.custom_disposition_campaigns
  for all to authenticated
  using (
    (select public.is_admin())
    or (
      campaign_id = any ((select public.my_managed_campaign_ids())::uuid[])
      and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'manager' and p.can_edit_flows)
    )
  )
  with check (
    (select public.is_admin())
    or (
      campaign_id = any ((select public.my_managed_campaign_ids())::uuid[])
      and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'manager' and p.can_edit_flows)
    )
  );

grant select, insert, update, delete on public.custom_disposition_campaigns to authenticated;
revoke all on public.custom_disposition_campaigns from anon;

-- Alleen een admin mag een reden voor ALLE projecten laten gelden.
create or replace function public.custom_dispositions_alle_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.alle_projecten and (tg_op = 'INSERT' or not old.alle_projecten)
     and (select auth.uid()) is not null and not (select public.is_admin()) then
    raise exception 'Alleen een admin kan een afboekreden voor alle projecten aanzetten';
  end if;
  return new;
end $$;
revoke all on function public.custom_dispositions_alle_guard() from public, anon;
drop trigger if exists tr_custom_dispositions_alle_guard on public.custom_dispositions;
create trigger tr_custom_dispositions_alle_guard
  before insert or update of alle_projecten on public.custom_dispositions
  for each row execute function public.custom_dispositions_alle_guard();

-- v176-afscherming: wie in een eigen organisatie zit ziet alleen redenen die
-- overal gelden, die aan een van zijn projecten hangen, of die hij zelf maakte.
drop policy if exists custom_dispositions_org on public.custom_dispositions;
create policy custom_dispositions_org on public.custom_dispositions as restrictive for select to authenticated
  using (
    (select public.my_org_id()) is null
    or alle_projecten
    or created_by = (select auth.uid())
    or campaign_id in (select id from public.campaigns)
    or exists (
      select 1 from public.custom_disposition_campaigns x
      where x.disposition_id = custom_dispositions.id
        and x.campaign_id in (select id from public.campaigns)
    )
  );

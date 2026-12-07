-- ReachConnect v173 (2026-12-07) - Google Agenda: meerdere Google-accounts per medewerker.
--
-- Was: 1 Google-account per medewerker (user_id was de primary key).
-- Nu:  meerdere accounts per medewerker. Precies 1 daarvan is het HOOFDACCOUNT
--      (is_hoofd): daar staat de agenda "ReachConnect afspraken" en daar gaan de
--      afspraken heen. Van ALLE gekoppelde accounts wordt de bezette tijd
--      opgehaald (per account aan of uit te zetten).
--
-- agenda_blocks.google_account_id zegt uit welk account een Google-blokkade
-- komt, zodat elke ronde alleen de blokkades van dat ene account opnieuw gezet
-- worden. Edge Functions: google-agenda-oauth v9, -push v11, -busy v9.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. google_agenda_accounts: eigen id als sleutel, is_hoofd erbij
-- ---------------------------------------------------------------------------
alter table public.google_agenda_accounts
  add column if not exists id uuid not null default gen_random_uuid();
-- bestaande rijen zijn het hoofdaccount; nieuwe rijen standaard niet
alter table public.google_agenda_accounts
  add column if not exists is_hoofd boolean not null default true;
alter table public.google_agenda_accounts alter column is_hoofd set default false;

alter table public.google_agenda_accounts drop constraint if exists google_agenda_accounts_pkey;
alter table public.google_agenda_accounts add constraint google_agenda_accounts_pkey primary key (id);

create index if not exists idx_google_agenda_accounts_user
  on public.google_agenda_accounts (user_id);
-- hetzelfde Google-account maar 1 keer per medewerker
create unique index if not exists google_agenda_accounts_user_email
  on public.google_agenda_accounts (user_id, lower(google_email));
-- hooguit 1 hoofdaccount per medewerker
create unique index if not exists google_agenda_accounts_een_hoofd
  on public.google_agenda_accounts (user_id) where is_hoofd;

-- ---------------------------------------------------------------------------
-- 2. agenda_blocks: uit welk Google-account komt deze blokkade?
-- ---------------------------------------------------------------------------
alter table public.agenda_blocks add column if not exists google_account_id uuid;

update public.agenda_blocks b
   set google_account_id = g.id
  from public.google_agenda_accounts g
 where b.bron = 'google' and b.user_id = g.user_id and b.google_account_id is null;

create index if not exists idx_agenda_blocks_google_account
  on public.agenda_blocks (google_account_id) where google_account_id is not null;

-- ---------------------------------------------------------------------------
-- 3. Lijst van eigen accounts voor de browser (zonder tokens)
-- ---------------------------------------------------------------------------
create or replace function public.google_agenda_accounts_lijst()
returns table (
  id uuid, google_email text, is_hoofd boolean, push_enabled boolean,
  busy_import_enabled boolean, connected_at timestamptz, last_push_at timestamptz,
  last_busy_sync_at timestamptz, last_error text, last_error_at timestamptz,
  opnieuw_koppelen boolean
)
language sql stable security definer set search_path = public, pg_temp as $$
  select g.id, g.google_email, g.is_hoofd, g.push_enabled, g.busy_import_enabled,
         g.connected_at, g.last_push_at, g.last_busy_sync_at, g.last_error,
         g.last_error_at, g.opnieuw_koppelen
  from public.google_agenda_accounts g
  where g.user_id = (select auth.uid())
  order by g.is_hoofd desc, g.connected_at;
$$;
revoke all on function public.google_agenda_accounts_lijst() from public, anon;
grant execute on function public.google_agenda_accounts_lijst() to authenticated, service_role;

-- Instellen per account. p_push geldt alleen voor het hoofdaccount.
create or replace function public.google_agenda_account_instellen(p_id uuid, p_push boolean, p_busy boolean)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Niet ingelogd'; end if;
  update public.google_agenda_accounts
     set push_enabled = case when is_hoofd then coalesce(p_push, push_enabled) else push_enabled end,
         busy_import_enabled = coalesce(p_busy, busy_import_enabled)
   where id = p_id and user_id = auth.uid();
  if not found then raise exception 'Dit Google-account is niet van jou'; end if;
  -- bezet-import uit: de blokkades van dit account meteen opruimen
  if p_busy is false then
    delete from public.agenda_blocks
     where google_account_id = p_id and user_id = auth.uid()
       and bron = 'google' and start_at >= now();
  end if;
end $$;
revoke all on function public.google_agenda_account_instellen(uuid, boolean, boolean) from public, anon;
grant execute on function public.google_agenda_account_instellen(uuid, boolean, boolean) to authenticated;

-- Hoofdaccount wisselen. Alleen de Edge Function (service_role) roept dit aan,
-- nadat de agenda "ReachConnect afspraken" in het nieuwe account bestaat.
create or replace function public.google_agenda_hoofd_zetten(p_user uuid, p_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_push boolean;
begin
  select push_enabled into v_push from public.google_agenda_accounts
   where user_id = p_user and is_hoofd limit 1;
  update public.google_agenda_accounts set is_hoofd = false
   where user_id = p_user and is_hoofd and id <> p_id;
  update public.google_agenda_accounts
     set is_hoofd = true, push_enabled = coalesce(v_push, true)
   where id = p_id and user_id = p_user;
  if not found then raise exception 'Account niet gevonden'; end if;
end $$;
revoke all on function public.google_agenda_hoofd_zetten(uuid, uuid) from public, anon, authenticated;
grant execute on function public.google_agenda_hoofd_zetten(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Oude RPC's blijven werken (browsers met een oude versie van de app)
-- ---------------------------------------------------------------------------
create or replace function public.google_agenda_status_v2()
 returns table(google_email text, push_enabled boolean, busy_import_enabled boolean,
               connected_at timestamptz, last_push_at timestamptz, last_busy_sync_at timestamptz,
               last_error text, last_error_at timestamptz, opnieuw_koppelen boolean)
 language sql stable security definer
 set search_path to 'public', 'pg_temp'
as $$
  select g.google_email, g.push_enabled, g.busy_import_enabled, g.connected_at,
         g.last_push_at, g.last_busy_sync_at, g.last_error, g.last_error_at, g.opnieuw_koppelen
  from public.google_agenda_accounts g
  where g.user_id = (select auth.uid()) and g.is_hoofd;
$$;

create or replace function public.google_agenda_instellen(p_push boolean, p_busy boolean)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Niet ingelogd'; end if;
  update public.google_agenda_accounts
     set push_enabled = case when is_hoofd then coalesce(p_push, push_enabled) else push_enabled end,
         busy_import_enabled = coalesce(p_busy, busy_import_enabled)
   where user_id = auth.uid();
  if p_busy is false then
    delete from public.agenda_blocks
     where user_id = auth.uid() and bron = 'google' and start_at >= now();
  end if;
end $$;

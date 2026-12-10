-- v181 (2026-12-10): tellers voor het Dashboard zonder alle leads op te halen.
-- security invoker: de RLS van leads bepaalt wat je telt (zelfde als wat je ziet).
-- Toegepast via MCP op 2026-12-10.
create or replace function public.dashboard_tellers()
returns table(status text, aantal bigint)
language sql stable security invoker set search_path = public as $$
  select l.status, count(*)::bigint
  from public.leads l
  left join public.lead_lists ll on ll.id = l.lead_list_id
  left join public.campaigns c on c.id = ll.campaign_id
  where l.deleted_at is null
    and coalesce(c.type, '') <> 'recruitment'
  group by l.status
$$;
revoke all on function public.dashboard_tellers() from public, anon;
grant execute on function public.dashboard_tellers() to authenticated;

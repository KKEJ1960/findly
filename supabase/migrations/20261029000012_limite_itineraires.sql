-- =============================================================================
-- Findly — migration 12 : limite des itinéraires portée à 60 calculs / heure
-- =============================================================================
-- Identique à la migration 11, seule la limite change (30 → 60) : une session
-- d'une heure à pied, avec des changements de mode, ne doit pas l'atteindre.
-- =============================================================================

create or replace function public.route_access(p_session_id uuid, p_consume boolean default true)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  if not exists (
    select 1 from public.search_sessions s
    where s.id = p_session_id
      and v_uid in (s.requester_id, s.target_id)
      and s.status = 'active'
      and s.expires_at > now()
  ) then
    raise exception using errcode = 'P0001', message = 'search_not_active',
      detail = 'Cette recherche n''est plus active.';
  end if;

  if p_consume then
    perform private.consume_rate_limit('route', 60, interval '1 hour');
  end if;
  return true;
end;
$$;

revoke execute on function public.route_access(uuid, boolean) from public, anon;
grant execute on function public.route_access(uuid, boolean) to authenticated;

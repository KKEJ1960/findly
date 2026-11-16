-- =============================================================================
-- Findly — « Y aller » vers une sortie sans en faire un fanion
-- =============================================================================
-- Avant : « Y aller » sur un événement créait un fanion à cet endroit (ou reprenait
-- le mien), seul moyen d'obtenir un itinéraire. Désormais l'itinéraire peut viser
-- l'événement lui-même : Mes lieux ne se remplit plus de lieux jamais choisis.
-- Mêmes règles que pour un fanion : connecté, itinéraires ouverts, 60 calculs / heure.
-- =============================================================================

create or replace function public.event_route_access(p_event_id uuid, p_consume boolean default true)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  -- Un événement public, pas annulé (6), pas terminé depuis plus d'un jour.
  if p_event_id is null or not exists (
    select 1 from public.events e
    where e.id = p_event_id and e.status <> 6 and e.ends_at > now() - interval '1 day'
  ) then
    raise exception using errcode = 'P0001', message = 'event_not_found', detail = 'Cet événement n''existe plus.';
  end if;
  if p_consume then
    if not (select c.routes_enabled from public.app_config c) then
      raise exception using errcode = 'P0001', message = 'feature_disabled', detail = 'Les itinéraires sont momentanément désactivés.';
    end if;
    perform private.consume_rate_limit('route', 60, interval '1 hour');
  end if;
  return true;
end;
$$;

revoke execute on function public.event_route_access(uuid, boolean) from public, anon;
grant execute on function public.event_route_access(uuid, boolean) to authenticated;

-- =============================================================================
-- Retrouve-moi — Tâches planifiées (pg_cron)
-- =============================================================================
-- - Chaque minute : expire les demandes sans réponse (5 min) et les sessions
--   actives arrivées à leur durée maximale (2 h). Cela coupe l'accès au canal
--   temps réel et prévient les participants (broadcast + push).
-- - Chaque nuit : supprime l'historique des recherches terminées depuis 30 jours.
-- =============================================================================

create extension if not exists pg_cron;

create or replace function private.purge_old_search_sessions()
returns integer
language sql
security definer
set search_path = ''
as $$
  with deleted as (
    delete from public.search_sessions
    where status not in ('pending', 'active')
      and coalesce(ended_at, created_at) < now() - interval '30 days'
    returning 1
  )
  select count(*)::integer from deleted;
$$;

revoke execute on function private.purge_old_search_sessions() from public, anon, authenticated;

-- cron.schedule avec un nom remplace la tâche existante : migration rejouable.
select cron.schedule(
  'expire-search-sessions',
  '* * * * *',
  'select private.expire_search_sessions()'
);

select cron.schedule(
  'purge-old-search-sessions',
  '17 3 * * *',
  'select private.purge_old_search_sessions()'
);

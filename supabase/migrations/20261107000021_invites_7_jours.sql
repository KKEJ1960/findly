-- =============================================================================
-- Findly — migration 21 : invités nettoyés après 7 jours, liste admin sans invités
-- =============================================================================
-- - Les comptes invités (anonymes, créés au premier lancement avant l'inscription)
--   inactifs depuis 7 jours (au lieu de 30) sont supprimés chaque nuit (tâche
--   pg_cron « purge-inactive-guests », inchangée). Jamais un vrai compte, ni un
--   invité qui a une recherche en cours.
-- - admin_list_users : les invités sont masqués par défaut (p_include_guests).
-- =============================================================================

create or replace function private.purge_inactive_guests()
returns integer
language sql
security definer
set search_path = ''
as $$
  with deleted as (
    delete from auth.users u
    where u.is_anonymous
      and greatest(
            u.created_at,
            u.last_sign_in_at,
            (select max(s.updated_at) from auth.sessions s where s.user_id = u.id)
          ) < now() - interval '7 days'
      and not exists (
        select 1
        from public.search_sessions ss
        where ss.status in ('pending', 'active')
          and u.id in (ss.requester_id, ss.target_id)
      )
    returning 1
  )
  select count(*)::integer from deleted;
$$;

revoke execute on function private.purge_inactive_guests() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Liste des comptes de l'admin : invités masqués par défaut
-- -----------------------------------------------------------------------------
drop function public.admin_list_users(text, integer, integer);

create function public.admin_list_users(p_query text default null, p_limit integer default 50, p_offset integer default 0, p_include_guests boolean default false)
returns table (
  id uuid, display_name text, username text, email text, avatar_color text, avatar_config jsonb,
  created_at timestamptz, last_sign_in_at timestamptz, is_anonymous boolean, onboarded boolean,
  suspended_at timestamptz, friends bigint, places bigint, found_total integer,
  reports_pending bigint, reports_valid bigint, total_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  with filtered as (
    select p.*, u.email::text as email, u.last_sign_in_at, coalesce(u.is_anonymous, false) as is_anonymous
    from public.profiles p
    join auth.users u on u.id = p.id
    where (p_include_guests or not coalesce(u.is_anonymous, false))
      and (p_query is null or p_query = ''
        or p.display_name ilike '%' || p_query || '%'
        or p.username ilike '%' || p_query || '%'
        or u.email ilike '%' || p_query || '%')
  )
  select f.id, f.display_name, f.username, f.email, f.avatar_color, f.avatar_config,
    f.created_at, f.last_sign_in_at, f.is_anonymous, f.onboarded, f.suspended_at,
    (select count(*) from public.friendships fr where fr.status = 'accepted' and f.id in (fr.requester_id, fr.addressee_id)),
    (select count(*) from public.places pl where pl.user_id = f.id),
    coalesce((select s.found_total from public.user_stats s where s.user_id = f.id), 0),
    (select count(*) from public.reports r where r.reported_id = f.id and r.status = 'pending'),
    (select count(*) from public.reports r where r.reported_id = f.id and r.status = 'valid'),
    count(*) over ()
  from filtered f
  order by (select count(*) from public.reports r where r.reported_id = f.id and r.status = 'pending') desc, f.created_at desc
  limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
$$;

revoke execute on function public.admin_list_users(text, integer, integer, boolean) from public, anon, authenticated;
grant execute on function public.admin_list_users(text, integer, integer, boolean) to service_role;

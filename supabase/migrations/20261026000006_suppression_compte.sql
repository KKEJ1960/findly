-- =============================================================================
-- Retrouve-moi — Suppression de compte et purge des invités inactifs
-- =============================================================================
-- 1. public.delete_my_account() : l'utilisateur connecté supprime SON compte.
--    Appel côté client :
--      await supabase.rpc('delete_my_account');
--      await supabase.auth.signOut();
-- 2. Tâche pg_cron quotidienne : supprime les comptes anonymes inactifs depuis
--    plus de 30 jours qui n'ont aucune recherche ouverte.
--
-- La suppression d'une ligne auth.users supprime en cascade : profil, amitiés,
-- recherches, abonnements push (voir 20261022000001_schema_et_rls.sql).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Suppression de son propre compte
-- -----------------------------------------------------------------------------
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  -- Fermer d'abord les recherches ouvertes, pour que les triggers préviennent
  -- l'autre participant (broadcast status_changed + notification push) avant que
  -- la cascade ne supprime les lignes. Mêmes règles que end_search.
  update public.search_sessions s
  set status = case
                 when s.status = 'active' then 'ended'::public.search_status
                 when s.requester_id = v_uid then 'cancelled'::public.search_status
                 else 'refused'::public.search_status
               end,
      ended_at = now(),
      ended_by = v_uid
  where s.status in ('pending', 'active')
    and v_uid in (s.requester_id, s.target_id);

  -- Uniquement l'appelant : v_uid vient du JWT, jamais d'un paramètre.
  delete from auth.users where id = v_uid;
end;
$$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Purge des comptes anonymes inactifs
-- -----------------------------------------------------------------------------
-- « Inactif » = aucune connexion ni rafraîchissement de session depuis 30 jours.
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
          ) < now() - interval '30 days'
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

select cron.schedule(
  'purge-inactive-guests',
  '41 3 * * *',
  'select private.purge_inactive_guests()'
);

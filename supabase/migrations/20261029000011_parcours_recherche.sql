-- =============================================================================
-- Findly — migration 11 : parcours de recherche (carte en direct, itinéraires)
-- =============================================================================
-- 1. Durée de partage : 60 min autorisées (5, 15, 30, 60), plafond de sécurité 60 min.
-- 2. Contrainte en base : une session ne peut jamais durer plus de 60 min.
-- 3. route_access : contrôle d'accès + limite d'appels pour l'Edge Function « route ».
-- Aucune position n'est stockée : elles ne circulent que sur le canal privé session:<id>.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. user_settings.session_minutes : + 60
-- -----------------------------------------------------------------------------
alter table public.user_settings drop constraint if exists user_settings_session_minutes_check;
alter table public.user_settings
  add constraint user_settings_session_minutes_check check (session_minutes in (5, 15, 30, 60));

-- -----------------------------------------------------------------------------
-- 2. Plafond de sécurité : 60 min après l'acceptation (5 min pour répondre si en attente).
--    NOT VALID : les anciennes sessions closes ne sont pas revérifiées, toutes les
--    nouvelles lignes et mises à jour le sont.
-- -----------------------------------------------------------------------------
alter table public.search_sessions
  add constraint search_sessions_max_duration
  check (expires_at <= coalesce(accepted_at, created_at) + interval '60 minutes') not valid;

-- -----------------------------------------------------------------------------
-- create_search : identique à la migration 10, plafond 30 → 60 min.
-- -----------------------------------------------------------------------------
create or replace function public.create_search(p_target_id uuid)
returns public.search_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_row public.search_sessions;
  v_ghost_until timestamptz;
  v_minutes integer;
  v_auto boolean;
begin
  if p_target_id = v_uid then
    raise exception using errcode = 'P0001', message = 'cannot_search_self',
      detail = 'Tu ne peux pas te rechercher toi-même.';
  end if;

  if not private.are_friends(v_uid, p_target_id) or private.is_blocked(v_uid, p_target_id) then
    raise exception using errcode = 'P0001', message = 'not_friends',
      detail = 'Vous devez être amis pour lancer une recherche.';
  end if;

  perform private.require_member_target(p_target_id);

  select s.ghost_until, s.session_minutes into v_ghost_until, v_minutes
  from public.user_settings s where s.user_id = p_target_id;

  if v_ghost_until is not null and v_ghost_until > now() then
    raise exception using errcode = 'P0001', message = 'target_unavailable',
      detail = 'Ce pote n''est pas disponible pour le moment.';
  end if;

  perform private.expire_search_sessions();

  if exists (
    select 1 from public.search_sessions s
    where s.status in ('pending', 'active')
      and least(s.requester_id, s.target_id) = least(v_uid, p_target_id)
      and greatest(s.requester_id, s.target_id) = greatest(v_uid, p_target_id)
  ) then
    raise exception using errcode = 'P0001', message = 'search_already_open',
      detail = 'Une recherche est déjà en cours avec cet ami.';
  end if;

  if exists (
    select 1 from public.search_sessions s
    where s.requester_id = v_uid and s.target_id = p_target_id
      and s.created_at > now() - interval '30 seconds'
  ) then
    raise exception using errcode = 'P0001', message = 'too_many_requests',
      detail = 'Patiente quelques secondes avant de relancer une recherche.';
  end if;

  v_minutes := least(coalesce(v_minutes, 15), 60);
  v_auto := exists (
    select 1 from public.friend_settings fs
    where fs.user_id = p_target_id and fs.friend_id = v_uid and fs.allow_auto_search
  );

  begin
    if v_auto then
      insert into public.search_sessions (requester_id, target_id, status, accepted_at, expires_at)
      values (v_uid, p_target_id, 'active', now(), now() + make_interval(mins => v_minutes))
      returning * into v_row;
    else
      insert into public.search_sessions (requester_id, target_id)
      values (v_uid, p_target_id)
      returning * into v_row;
    end if;
  exception when unique_violation then
    raise exception using errcode = 'P0001', message = 'search_already_open',
      detail = 'Une recherche est déjà en cours avec cet ami.';
  end;

  return v_row;
end;
$$;

-- -----------------------------------------------------------------------------
-- accept_search : identique à la migration 9, plafond 30 → 60 min.
-- -----------------------------------------------------------------------------
create or replace function public.accept_search(p_session_id uuid)
returns public.search_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_row public.search_sessions;
  v_minutes integer;
begin
  select * into v_row
  from public.search_sessions s
  where s.id = p_session_id and v_uid in (s.requester_id, s.target_id)
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'search_not_found', detail = 'Recherche introuvable.';
  end if;
  if v_row.target_id <> v_uid then
    raise exception using errcode = 'P0001', message = 'not_target',
      detail = 'Seule la personne recherchée peut accepter.';
  end if;
  if v_row.status <> 'pending' then
    raise exception using errcode = 'P0001', message = 'search_not_pending',
      detail = 'Cette recherche n''est plus en attente.';
  end if;
  if v_row.expires_at <= now() then
    raise exception using errcode = 'P0001', message = 'search_expired', detail = 'Cette demande a expiré.';
  end if;

  select least(coalesce(s.session_minutes, 15), 60) into v_minutes
  from public.user_settings s where s.user_id = v_uid;

  update public.search_sessions
  set status = 'active', accepted_at = now(), expires_at = now() + make_interval(mins => coalesce(v_minutes, 15))
  where id = v_row.id
  returning * into v_row;

  return v_row;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. route_access : appelée par l'Edge Function « route » AVEC le jeton de l'utilisateur.
--    Vérifie que l'appelant est un compte complet ET participant d'une session active
--    non expirée. p_consume = true (calcul réel, hors cache) : 30 appels / heure.
-- -----------------------------------------------------------------------------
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
    perform private.consume_rate_limit('route', 30, interval '1 hour');
  end if;
  return true;
end;
$$;

revoke execute on function public.route_access(uuid, boolean) from public, anon;
grant execute on function public.route_access(uuid, boolean) to authenticated;

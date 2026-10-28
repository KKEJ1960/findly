-- =============================================================================
-- Retrouve-moi — Prompt 2 : fonctions métier (RPC)
-- =============================================================================
-- Appel côté client : supabase.rpc('create_search', { p_target_id: '...' })
--
-- En cas d'erreur, `error.message` contient un code stable, à traduire dans
-- l'interface ; `error.details` contient une explication en français.
--   not_authenticated, friend_code_not_found, cannot_add_self, already_friends,
--   friend_request_already_sent, friend_request_not_found, not_friends,
--   cannot_search_self, search_already_open, too_many_requests,
--   search_not_found, not_target, search_not_pending, search_expired,
--   search_already_closed
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Utilitaires internes
-- -----------------------------------------------------------------------------
create or replace function private.require_uid()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'not_authenticated',
      detail = 'Vous devez être connecté.';
  end if;
  return v_uid;
end;
$$;

create or replace function private.are_friends(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.friendships f
    where f.status = 'accepted'
      and least(f.requester_id, f.addressee_id) = least(p_a, p_b)
      and greatest(f.requester_id, f.addressee_id) = greatest(p_a, p_b)
  );
$$;

-- Passe en « expired » les recherches dont le délai est dépassé.
-- Appelée par pg_cron chaque minute (migration 5) et avant chaque création.
create or replace function private.expire_search_sessions()
returns integer
language sql
security definer
set search_path = ''
as $$
  with expired as (
    update public.search_sessions
    set status = 'expired', ended_at = now()
    where status in ('pending', 'active')
      and expires_at <= now()
    returning 1
  )
  select count(*)::integer from expired;
$$;

-- =============================================================================
-- Amis
-- =============================================================================

-- Envoie une demande d'ami à partir du code ami. Si l'autre personne m'avait
-- déjà envoyé une demande, elle est acceptée directement.
create or replace function public.add_friend_by_code(p_code text)
returns public.friendships
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_friend_id uuid;
  v_row public.friendships;
begin
  select p.id into v_friend_id
  from public.profiles p
  where p.friend_code = upper(trim(p_code));

  if v_friend_id is null then
    raise exception using errcode = 'P0001', message = 'friend_code_not_found',
      detail = 'Aucun utilisateur ne correspond à ce code.';
  end if;

  if v_friend_id = v_uid then
    raise exception using errcode = 'P0001', message = 'cannot_add_self',
      detail = 'Vous ne pouvez pas vous ajouter vous-même.';
  end if;

  select * into v_row
  from public.friendships f
  where least(f.requester_id, f.addressee_id) = least(v_uid, v_friend_id)
    and greatest(f.requester_id, f.addressee_id) = greatest(v_uid, v_friend_id)
  for update;

  if found then
    if v_row.status = 'pending' and v_row.addressee_id = v_uid then
      update public.friendships
      set status = 'accepted', responded_at = now()
      where id = v_row.id
      returning * into v_row;
      return v_row;
    elsif v_row.status = 'accepted' then
      raise exception using errcode = 'P0001', message = 'already_friends',
        detail = 'Vous êtes déjà amis.';
    else
      raise exception using errcode = 'P0001', message = 'friend_request_already_sent',
        detail = 'Une demande est déjà en attente.';
    end if;
  end if;

  insert into public.friendships (requester_id, addressee_id)
  values (v_uid, v_friend_id)
  returning * into v_row;

  return v_row;
end;
$$;

-- Accepte (p_accept = true) ou refuse une demande d'ami reçue.
-- Un refus supprime la demande et renvoie NULL.
create or replace function public.respond_friend_request(p_friendship_id uuid, p_accept boolean)
returns public.friendships
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_row public.friendships;
begin
  select * into v_row
  from public.friendships f
  where f.id = p_friendship_id
    and f.addressee_id = v_uid
    and f.status = 'pending'
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'friend_request_not_found',
      detail = 'Demande introuvable ou déjà traitée.';
  end if;

  if p_accept then
    update public.friendships
    set status = 'accepted', responded_at = now()
    where id = v_row.id
    returning * into v_row;
    return v_row;
  end if;

  delete from public.friendships where id = v_row.id;
  return null;
end;
$$;

-- Supprime un ami (ou annule une demande envoyée) et ferme toute recherche
-- ouverte entre les deux personnes.
create or replace function public.remove_friend(p_friend_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  update public.search_sessions s
  set status = case
                 when s.status = 'active' then 'ended'::public.search_status
                 when s.requester_id = v_uid then 'cancelled'::public.search_status
                 else 'refused'::public.search_status
               end,
      ended_at = now(),
      ended_by = v_uid
  where s.status in ('pending', 'active')
    and least(s.requester_id, s.target_id) = least(v_uid, p_friend_id)
    and greatest(s.requester_id, s.target_id) = greatest(v_uid, p_friend_id);

  delete from public.friendships f
  where least(f.requester_id, f.addressee_id) = least(v_uid, p_friend_id)
    and greatest(f.requester_id, f.addressee_id) = greatest(v_uid, p_friend_id);
end;
$$;

-- =============================================================================
-- Recherches
-- =============================================================================

-- Crée une recherche : « je veux retrouver cet ami ».
create or replace function public.create_search(p_target_id uuid)
returns public.search_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_row public.search_sessions;
begin
  if p_target_id = v_uid then
    raise exception using errcode = 'P0001', message = 'cannot_search_self',
      detail = 'Vous ne pouvez pas vous rechercher vous-même.';
  end if;

  if not private.are_friends(v_uid, p_target_id) then
    raise exception using errcode = 'P0001', message = 'not_friends',
      detail = 'Vous devez être amis pour lancer une recherche.';
  end if;

  -- Libère les recherches arrivées à échéance (au cas où le cron aurait du retard).
  perform private.expire_search_sessions();

  if exists (
    select 1
    from public.search_sessions s
    where s.status in ('pending', 'active')
      and least(s.requester_id, s.target_id) = least(v_uid, p_target_id)
      and greatest(s.requester_id, s.target_id) = greatest(v_uid, p_target_id)
  ) then
    raise exception using errcode = 'P0001', message = 'search_already_open',
      detail = 'Une recherche est déjà en cours avec cet ami.';
  end if;

  -- Anti-spam de notifications : une nouvelle demande au même ami toutes les 30 s max.
  if exists (
    select 1
    from public.search_sessions s
    where s.requester_id = v_uid
      and s.target_id = p_target_id
      and s.created_at > now() - interval '30 seconds'
  ) then
    raise exception using errcode = 'P0001', message = 'too_many_requests',
      detail = 'Patientez quelques secondes avant de relancer une recherche.';
  end if;

  begin
    insert into public.search_sessions (requester_id, target_id)
    values (v_uid, p_target_id)
    returning * into v_row;
  exception when unique_violation then
    raise exception using errcode = 'P0001', message = 'search_already_open',
      detail = 'Une recherche est déjà en cours avec cet ami.';
  end;

  return v_row;
end;
$$;

-- La personne recherchée accepte : la session devient active pour 2 heures.
create or replace function public.accept_search(p_session_id uuid)
returns public.search_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_row public.search_sessions;
begin
  select * into v_row
  from public.search_sessions s
  where s.id = p_session_id
    and v_uid in (s.requester_id, s.target_id)
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'search_not_found',
      detail = 'Recherche introuvable.';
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
    raise exception using errcode = 'P0001', message = 'search_expired',
      detail = 'Cette demande a expiré.';
  end if;

  update public.search_sessions
  set status = 'active',
      accepted_at = now(),
      expires_at = now() + interval '2 hours'
  where id = v_row.id
  returning * into v_row;

  return v_row;
end;
$$;

-- La personne recherchée refuse.
create or replace function public.refuse_search(p_session_id uuid)
returns public.search_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_row public.search_sessions;
begin
  select * into v_row
  from public.search_sessions s
  where s.id = p_session_id
    and v_uid in (s.requester_id, s.target_id)
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'search_not_found',
      detail = 'Recherche introuvable.';
  end if;

  if v_row.target_id <> v_uid then
    raise exception using errcode = 'P0001', message = 'not_target',
      detail = 'Seule la personne recherchée peut refuser.';
  end if;

  if v_row.status <> 'pending' then
    raise exception using errcode = 'P0001', message = 'search_not_pending',
      detail = 'Cette recherche n''est plus en attente.';
  end if;

  update public.search_sessions
  set status = 'refused', ended_at = now(), ended_by = v_uid
  where id = v_row.id
  returning * into v_row;

  return v_row;
end;
$$;

-- Termine une recherche, par l'un ou l'autre des participants :
--   en attente + demandeur  -> cancelled
--   en attente + recherché  -> refused
--   active                  -> ended
create or replace function public.end_search(p_session_id uuid)
returns public.search_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_row public.search_sessions;
  v_new_status public.search_status;
begin
  select * into v_row
  from public.search_sessions s
  where s.id = p_session_id
    and v_uid in (s.requester_id, s.target_id)
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'search_not_found',
      detail = 'Recherche introuvable.';
  end if;

  if v_row.status = 'active' then
    v_new_status := 'ended';
  elsif v_row.status = 'pending' then
    v_new_status := case when v_row.requester_id = v_uid then 'cancelled' else 'refused' end;
  else
    raise exception using errcode = 'P0001', message = 'search_already_closed',
      detail = 'Cette recherche est déjà terminée.';
  end if;

  update public.search_sessions
  set status = v_new_status, ended_at = now(), ended_by = v_uid
  where id = v_row.id
  returning * into v_row;

  return v_row;
end;
$$;

-- =============================================================================
-- Notifications push : enregistrement des abonnements du navigateur
-- =============================================================================

-- À appeler après `registration.pushManager.subscribe(...)` :
--   const { endpoint, keys } = subscription.toJSON();
--   supabase.rpc('register_push_subscription', {
--     p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth,
--     p_user_agent: navigator.userAgent })
create or replace function public.register_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_user_agent text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (v_uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
  set user_id = excluded.user_id,
      p256dh = excluded.p256dh,
      auth = excluded.auth,
      user_agent = excluded.user_agent;
end;
$$;

create or replace function public.unregister_push_subscription(p_endpoint text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  delete from public.push_subscriptions
  where endpoint = p_endpoint and user_id = v_uid;
end;
$$;

-- -----------------------------------------------------------------------------
-- Droits d'exécution
-- -----------------------------------------------------------------------------
revoke execute on function private.require_uid() from public, anon, authenticated;
revoke execute on function private.are_friends(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.expire_search_sessions() from public, anon, authenticated;

revoke execute on function public.add_friend_by_code(text) from public, anon;
revoke execute on function public.respond_friend_request(uuid, boolean) from public, anon;
revoke execute on function public.remove_friend(uuid) from public, anon;
revoke execute on function public.create_search(uuid) from public, anon;
revoke execute on function public.accept_search(uuid) from public, anon;
revoke execute on function public.refuse_search(uuid) from public, anon;
revoke execute on function public.end_search(uuid) from public, anon;
revoke execute on function public.register_push_subscription(text, text, text, text) from public, anon;
revoke execute on function public.unregister_push_subscription(text) from public, anon;

grant execute on function public.add_friend_by_code(text) to authenticated;
grant execute on function public.respond_friend_request(uuid, boolean) to authenticated;
grant execute on function public.remove_friend(uuid) to authenticated;
grant execute on function public.create_search(uuid) to authenticated;
grant execute on function public.accept_search(uuid) to authenticated;
grant execute on function public.refuse_search(uuid) to authenticated;
grant execute on function public.end_search(uuid) to authenticated;
grant execute on function public.register_push_subscription(text, text, text, text) to authenticated;
grant execute on function public.unregister_push_subscription(text) to authenticated;

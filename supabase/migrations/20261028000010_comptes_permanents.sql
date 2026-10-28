-- =============================================================================
-- Findly — Vrais comptes (email confirmé + mot de passe) et bio
-- =============================================================================
-- Le compte anonyme créé au premier lancement est CONVERTI en compte permanent
-- (même user id) : email vérifié par code, puis mot de passe (côté client, via
-- supabase.auth). Ici, la base impose :
--   - onboarded = true seulement via complete_onboarding(), et seulement si
--     l'email est confirmé, le compte n'est plus anonyme, et prénom + pseudo +
--     avatar_config sont enregistrés ;
--   - toutes les fonctions d'amitié et de recherche refusent un appelant anonyme
--     ou non onboardé (code « account_required ») ;
--   - aucune demande ni recherche par pseudo ne peut viser un tel compte.
--
-- Nouveaux codes d'erreur : account_required, email_not_confirmed,
-- avatar_required, invalid_bio.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Bio (150 caractères max, visible par les amis via la RLS de profiles)
-- -----------------------------------------------------------------------------
alter table public.profiles
  add column bio text
  constraint profiles_bio_length check (bio is null or char_length(bio) <= 150);

grant update (bio) on public.profiles to authenticated;

-- onboarded n'est plus modifiable directement : seulement par complete_onboarding().
revoke update (onboarded) on public.profiles from authenticated;

-- Comptes existants anonymes ou sans email confirmé : onboarding à refaire.
update public.profiles p
set onboarded = false
from auth.users u
where u.id = p.id
  and p.onboarded
  and (u.is_anonymous or u.email_confirmed_at is null);

-- -----------------------------------------------------------------------------
-- 2. Contrôles d'identité de l'appelant
-- -----------------------------------------------------------------------------

-- Connecté (anonyme accepté) : onboarding, notifications, suppression de compte.
create or replace function private.require_signed_in()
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

-- Compte complet : connecté, NON anonyme (jeton et base) et onboardé.
-- Utilisée par toutes les fonctions d'amitié et de recherche.
create or replace function private.require_uid()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_signed_in();
begin
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
     or exists (select 1 from auth.users u where u.id = v_uid and u.is_anonymous)
     or not exists (select 1 from public.profiles p where p.id = v_uid and p.onboarded) then
    raise exception using errcode = 'P0001', message = 'account_required',
      detail = 'Crée ton compte Findly pour ajouter des potes et lancer des recherches.';
  end if;
  return v_uid;
end;
$$;

revoke execute on function private.require_signed_in() from public, anon, authenticated;
revoke execute on function private.require_uid() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Fonctions accessibles pendant l'onboarding (contrôle souple)
-- -----------------------------------------------------------------------------
create or replace function private.consume_rate_limit(p_action text, p_max integer, p_window interval)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_signed_in();
begin
  if (
    select count(*) from private.rate_limit_hits h
    where h.user_id = v_uid and h.action = p_action and h.created_at > now() - p_window
  ) >= p_max then
    raise exception using errcode = 'P0001', message = 'rate_limited',
      detail = 'Trop de tentatives. Réessaie un peu plus tard.';
  end if;
  insert into private.rate_limit_hits (user_id, action) values (v_uid, p_action);
end;
$$;

create or replace function public.is_username_available(p_username text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_signed_in();
begin
  perform private.consume_rate_limit('username_check', 20, interval '1 hour');
  if p_username is null or p_username !~ '^[a-z0-9_]{3,20}$' then
    return false;
  end if;
  return not exists (
    select 1 from public.profiles p
    where p.username = p_username and p.id <> v_uid
  );
end;
$$;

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
  v_uid uuid := private.require_signed_in();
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
  v_uid uuid := private.require_signed_in();
begin
  delete from public.push_subscriptions
  where endpoint = p_endpoint and user_id = v_uid;
end;
$$;

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_signed_in();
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
    and v_uid in (s.requester_id, s.target_id);

  delete from auth.users where id = v_uid;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Fin d'onboarding : email confirmé + prénom + pseudo + avatar (+ bio)
-- -----------------------------------------------------------------------------
drop function public.complete_onboarding(text, text);

create function public.complete_onboarding(p_display_name text, p_username text, p_bio text default null)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_signed_in();
  v_name text := trim(p_display_name);
  v_bio text := nullif(trim(p_bio), '');
  v_row public.profiles;
begin
  if not exists (
    select 1 from auth.users u
    where u.id = v_uid and not u.is_anonymous and u.email_confirmed_at is not null
  ) then
    raise exception using errcode = 'P0001', message = 'email_not_confirmed',
      detail = 'Confirme d''abord ton email avec le code reçu.';
  end if;

  if not exists (select 1 from public.profiles p where p.id = v_uid and p.avatar_config is not null) then
    raise exception using errcode = 'P0001', message = 'avatar_required',
      detail = 'Choisis d''abord ton avatar.';
  end if;

  if v_name is null or char_length(v_name) not between 1 and 30 then
    raise exception using errcode = 'P0001', message = 'invalid_display_name',
      detail = 'Le prénom doit faire entre 1 et 30 caractères.';
  end if;

  if p_username is null or p_username !~ '^[a-z0-9_]{3,20}$' then
    raise exception using errcode = 'P0001', message = 'invalid_username',
      detail = 'Le pseudo doit faire 3 à 20 caractères : lettres minuscules, chiffres ou _.';
  end if;

  if v_bio is not null and char_length(v_bio) > 150 then
    raise exception using errcode = 'P0001', message = 'invalid_bio',
      detail = 'La bio fait 150 caractères maximum.';
  end if;

  begin
    update public.profiles
    set display_name = v_name, username = p_username, bio = v_bio, onboarded = true
    where id = v_uid
    returning * into v_row;
  exception when unique_violation then
    raise exception using errcode = 'P0001', message = 'username_taken',
      detail = 'Ce pseudo vient d''être pris. Choisis-en un autre.';
  end;

  return v_row;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Personne ne peut viser un compte anonyme ou non onboardé
-- -----------------------------------------------------------------------------
create or replace function public.find_profile_by_username(p_username text)
returns table (id uuid, display_name text, username text, avatar_color text, avatar_config jsonb)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  perform private.consume_rate_limit('find_profile', 20, interval '1 hour');
  return query
    select p.id, p.display_name, p.username, p.avatar_color, p.avatar_config
    from public.profiles p
    where p.username = lower(trim(p_username))
      and p.onboarded
      and not private.is_blocked(v_uid, p.id)
    limit 1;
end;
$$;

-- send_friend_request : la cible doit être onboardée (sinon « user_not_found »,
-- comme si le pseudo n'existait pas). Corps identique à la migration 9 sinon.
create or replace function public.send_friend_request(p_username text, p_invite_token text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_target uuid;
  v_mode text;
  v_row public.friendships;
  v_token_ok boolean;
begin
  perform private.consume_rate_limit('friend_request', 10, interval '1 day');

  select p.id into v_target
  from public.profiles p
  where p.username = lower(trim(p_username)) and p.onboarded;
  if v_target is null then
    return jsonb_build_object('error', 'user_not_found');
  end if;
  if v_target = v_uid then
    return jsonb_build_object('error', 'cannot_add_self');
  end if;
  if private.is_blocked(v_uid, v_target) then
    return jsonb_build_object('error', 'unavailable');
  end if;

  select * into v_row
  from public.friendships f
  where least(f.requester_id, f.addressee_id) = least(v_uid, v_target)
    and greatest(f.requester_id, f.addressee_id) = greatest(v_uid, v_target)
  for update;

  if found then
    if v_row.status = 'accepted' then
      return jsonb_build_object('result', 'already_friends', 'friendship_id', v_row.id);
    end if;
    if v_row.requester_id = v_uid then
      return jsonb_build_object('result', 'already_sent', 'friendship_id', v_row.id);
    end if;
    update public.friendships set status = 'accepted', responded_at = now() where id = v_row.id;
    delete from private.friend_request_declines d where d.friendship_id = v_row.id;
    perform private.init_friend_settings(v_uid, v_target);
    perform private.init_friend_settings(v_target, v_uid);
    return jsonb_build_object('result', 'accepted', 'friendship_id', v_row.id);
  end if;

  select s.friend_requests_from into v_mode from public.user_settings s where s.user_id = v_target;
  v_token_ok := p_invite_token is not null and exists (
    select 1 from private.friend_invites i
    where i.token = p_invite_token and i.user_id = v_target and i.expires_at > now()
  );
  if v_mode = 'personne' or (v_mode = 'lien' and not v_token_ok) then
    return jsonb_build_object('error', 'unavailable');
  end if;

  insert into public.friendships (requester_id, addressee_id)
  values (v_uid, v_target)
  returning * into v_row;
  return jsonb_build_object('result', 'sent', 'friendship_id', v_row.id);
end;
$$;

-- Garde-fou supplémentaire pour les recherches : la cible doit être onboardée.
create or replace function private.require_member_target(p_user_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles p where p.id = p_user_id and p.onboarded) then
    raise exception using errcode = 'P0001', message = 'target_unavailable',
      detail = 'Ce pote n''est pas disponible pour le moment.';
  end if;
end;
$$;

revoke execute on function private.require_member_target(uuid) from public, anon, authenticated;

-- create_search : mêmes règles que la migration 9 + cible onboardée.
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

  v_minutes := least(coalesce(v_minutes, 15), 30);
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
-- 6. list_my_friends : + bio ; réservée aux comptes complets
-- -----------------------------------------------------------------------------
drop function public.list_my_friends();

create function public.list_my_friends()
returns table (
  friendship_id uuid,
  friend_id uuid,
  display_name text,
  username text,
  bio text,
  avatar_color text,
  avatar_config jsonb,
  onboarded boolean,
  found_count integer,
  allow_auto_search boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  return query
    select
      f.id,
      p.id,
      p.display_name,
      p.username,
      p.bio,
      p.avatar_color,
      p.avatar_config,
      p.onboarded,
      case when coalesce(s.show_found_count, true) then f.found_count end,
      coalesce(fs.allow_auto_search, false)
    from public.friendships f
    join public.profiles p
      on p.id = case when f.requester_id = v_uid then f.addressee_id else f.requester_id end
    left join public.user_settings s on s.user_id = p.id
    left join public.friend_settings fs on fs.user_id = v_uid and fs.friend_id = p.id
    where f.status = 'accepted'
      and v_uid in (f.requester_id, f.addressee_id)
    order by p.display_name;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Droits
-- -----------------------------------------------------------------------------
revoke execute on function public.complete_onboarding(text, text, text) from public, anon;
revoke execute on function public.list_my_friends() from public, anon;
grant execute on function public.complete_onboarding(text, text, text) to authenticated;
grant execute on function public.list_my_friends() to authenticated;

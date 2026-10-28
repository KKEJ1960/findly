-- =============================================================================
-- Findly — Amis « façon Snapchat » et réglages de recherche
-- =============================================================================
-- Tout se passe dans l'app : demande d'ami par pseudo exact (ou lien/QR qui
-- préremplit le pseudo), acceptation, refus discret, blocage, recherche
-- automatique par ami, mode fantôme et réglages appliqués CÔTÉ SERVEUR.
--
-- Remplace add_friend_by_code et respond_friend_request.
--
-- Nouveaux codes d'erreur (error.message) : rate_limited, target_unavailable,
-- search_not_active. send_friend_request ne lève pas d'erreur métier : elle
-- renvoie un objet JSON (voir plus bas) pour que chaque tentative compte dans
-- la limite de 10 par jour.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. Avatar personnalisé (créateur DiceBear, style à choisir)
-- -----------------------------------------------------------------------------
alter table public.profiles
  add column avatar_config jsonb
  constraint profiles_avatar_config_check check (
    avatar_config is null
    or (jsonb_typeof(avatar_config) = 'object' and octet_length(avatar_config::text) <= 2048)
  );

grant update (avatar_config) on public.profiles to authenticated;

-- -----------------------------------------------------------------------------
-- 1. Réglages utilisateur (une ligne par profil, créée automatiquement)
-- -----------------------------------------------------------------------------
create table public.user_settings (
  user_id                   uuid primary key references public.profiles (id) on delete cascade,
  -- Mode fantôme actif si ghost_until > now() ; 'infinity' = jusqu'à ce que je le coupe.
  ghost_until               timestamptz,
  default_allow_auto_search boolean not null default false,
  friend_requests_from      text not null default 'pseudo'
                            check (friend_requests_from in ('pseudo', 'lien', 'personne')),
  session_minutes           integer not null default 15 check (session_minutes in (5, 15, 30)),
  flash_enabled             boolean not null default true,
  sound_enabled             boolean not null default true,
  beeps_enabled             boolean not null default true,
  notify_friend_requests    boolean not null default true,
  notify_searches           boolean not null default true,
  notify_accepted           boolean not null default true,
  show_found_count          boolean not null default true,
  updated_at                timestamptz not null default now()
);

insert into public.user_settings (user_id) select id from public.profiles on conflict do nothing;

create trigger user_settings_set_updated_at
  before update on public.user_settings
  for each row execute function private.set_updated_at();

create or replace function private.create_user_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_settings (user_id) values (new.id) on conflict do nothing;
  return new;
end;
$$;

create trigger profiles_create_user_settings
  after insert on public.profiles
  for each row execute function private.create_user_settings();

alter table public.user_settings enable row level security;

create policy "user_settings_select_own" on public.user_settings
  for select to authenticated using (user_id = (select auth.uid()));
create policy "user_settings_update_own" on public.user_settings
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.user_settings from anon, authenticated;
grant select on public.user_settings to authenticated;
grant update (
  ghost_until, default_allow_auto_search, friend_requests_from, session_minutes,
  flash_enabled, sound_enabled, beeps_enabled,
  notify_friend_requests, notify_searches, notify_accepted, show_found_count
) on public.user_settings to authenticated;
grant all on public.user_settings to service_role;

-- -----------------------------------------------------------------------------
-- 2. Blocages
-- -----------------------------------------------------------------------------
create table public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint blocks_not_self check (blocker_id <> blocked_id)
);

create index blocks_blocked_idx on public.blocks (blocked_id);

alter table public.blocks enable row level security;
create policy "blocks_select_own" on public.blocks
  for select to authenticated using (blocker_id = (select auth.uid()));

revoke all on public.blocks from anon, authenticated;
grant select on public.blocks to authenticated;
grant all on public.blocks to service_role;

-- Blocage dans un sens ou dans l'autre.
create or replace function private.is_blocked(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.blocks b
    where (b.blocker_id = p_a and b.blocked_id = p_b)
       or (b.blocker_id = p_b and b.blocked_id = p_a)
  );
$$;

-- -----------------------------------------------------------------------------
-- 3. Réglages par ami : « cet ami peut me chercher sans demander »
-- -----------------------------------------------------------------------------
-- (user_id = moi, friend_id = l'ami autorisé à me chercher sans acceptation)
create table public.friend_settings (
  user_id           uuid not null references public.profiles (id) on delete cascade,
  friend_id         uuid not null references public.profiles (id) on delete cascade,
  allow_auto_search boolean not null default false,
  updated_at        timestamptz not null default now(),
  primary key (user_id, friend_id),
  constraint friend_settings_not_self check (user_id <> friend_id)
);

create trigger friend_settings_set_updated_at
  before update on public.friend_settings
  for each row execute function private.set_updated_at();

alter table public.friend_settings enable row level security;
create policy "friend_settings_select_own" on public.friend_settings
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.friend_settings from anon, authenticated;
grant select on public.friend_settings to authenticated;
grant all on public.friend_settings to service_role;

-- -----------------------------------------------------------------------------
-- 4. Amitiés : compteur de retrouvailles, refus discrets, invitations
-- -----------------------------------------------------------------------------
alter table public.friendships
  add column found_count integer not null default 0 check (found_count >= 0);

-- found_count n'est lisible que via list_my_friends(), qui le masque si l'ami
-- a désactivé show_found_count.
revoke select on public.friendships from authenticated;
grant select (id, requester_id, addressee_id, status, created_at, responded_at)
  on public.friendships to authenticated;

-- Un refus n'est jamais révélé : la demande reste « en attente » pour
-- l'envoyeur (puis expire après 30 jours) et disparaît pour celui qui a refusé.
create table private.friend_request_declines (
  friendship_id uuid primary key references public.friendships (id) on delete cascade,
  declined_at   timestamptz not null default now()
);

create or replace function private.is_friend_request_declined(p_friendship_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.friend_request_declines d where d.friendship_id = p_friendship_id);
$$;

drop policy "friendships_select_participant" on public.friendships;
create policy "friendships_select_participant" on public.friendships
  for select to authenticated
  using (
    requester_id = (select auth.uid())
    or (addressee_id = (select auth.uid()) and not private.is_friend_request_declined(id))
  );

-- Jetons d'invitation (lien / QR code) : nécessaires si la cible n'accepte
-- les demandes que « par lien ». Ils ne créent jamais l'amitié eux-mêmes.
create table private.friend_invites (
  token      text primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);

create index friend_invites_user_idx on private.friend_invites (user_id, expires_at desc);

-- -----------------------------------------------------------------------------
-- 5. Recherches : marquage « retrouvés »
-- -----------------------------------------------------------------------------
alter table public.search_sessions add column found_at timestamptz;

-- -----------------------------------------------------------------------------
-- 6. Profils : lecture limitée à soi, ses amis, ses demandes et recherches en cours
-- -----------------------------------------------------------------------------
drop policy "profiles_select_self_and_friends" on public.profiles;
create policy "profiles_select_visible" on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    -- amis et demandes d'ami (la RLS de friendships masque les demandes refusées)
    or exists (
      select 1 from public.friendships f
      where (f.requester_id = (select auth.uid()) and f.addressee_id = profiles.id)
         or (f.addressee_id = (select auth.uid()) and f.requester_id = profiles.id)
    )
    -- recherches en cours
    or exists (
      select 1 from public.search_sessions s
      where s.status in ('pending', 'active')
        and ((s.requester_id = (select auth.uid()) and s.target_id = profiles.id)
          or (s.target_id = (select auth.uid()) and s.requester_id = profiles.id))
    )
  );

-- -----------------------------------------------------------------------------
-- 7. Limites d'appels
-- -----------------------------------------------------------------------------
create table private.rate_limit_hits (
  id         bigint generated always as identity primary key,
  user_id    uuid not null,
  action     text not null,
  created_at timestamptz not null default now()
);

create index rate_limit_hits_lookup_idx on private.rate_limit_hits (user_id, action, created_at desc);

-- Compte un appel ; lève rate_limited au-delà de p_max sur la fenêtre.
create or replace function private.consume_rate_limit(p_action text, p_max integer, p_window interval)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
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

-- =============================================================================
-- 8. Fonctions : profils et pseudos
-- =============================================================================

-- Profil minimal d'un pseudo EXACT (insensible à la casse) ; rien si blocage.
-- 20 appels par heure.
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
      and not private.is_blocked(v_uid, p.id)
    limit 1;
end;
$$;

-- Même règle que la migration 8, avec la limite de 20 appels par heure.
create or replace function public.is_username_available(p_username text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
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

-- =============================================================================
-- 9. Fonctions : amitiés
-- =============================================================================

-- Crée les réglages par ami par défaut (default_allow_auto_search de chacun).
create or replace function private.init_friend_settings(p_user uuid, p_friend uuid, p_allow boolean default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- p_allow null : crée la ligne avec le réglage par défaut, sans écraser une ligne existante.
  insert into public.friend_settings as fs (user_id, friend_id, allow_auto_search)
  values (
    p_user,
    p_friend,
    coalesce(p_allow, (select s.default_allow_auto_search from public.user_settings s where s.user_id = p_user), false)
  )
  on conflict (user_id, friend_id) do update
  set allow_auto_search = case when p_allow is null then fs.allow_auto_search else excluded.allow_auto_search end;
end;
$$;

-- Ferme les recherches ouvertes entre deux personnes (mêmes règles que end_search).
create or replace function private.close_open_searches(p_actor uuid, p_other uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.search_sessions s
  set status = case
                 when s.status = 'active' then 'ended'::public.search_status
                 when s.requester_id = p_actor then 'cancelled'::public.search_status
                 else 'refused'::public.search_status
               end,
      ended_at = now(),
      ended_by = p_actor
  where s.status in ('pending', 'active')
    and least(s.requester_id, s.target_id) = least(p_actor, p_other)
    and greatest(s.requester_id, s.target_id) = greatest(p_actor, p_other);
$$;

-- Lien / QR code : jeton d'invitation réutilisable 7 jours.
create or replace function public.create_friend_invite()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_token text;
begin
  select i.token into v_token
  from private.friend_invites i
  where i.user_id = v_uid and i.expires_at > now() + interval '1 day'
  order by i.expires_at desc
  limit 1;

  if v_token is null then
    v_token := replace(gen_random_uuid()::text, '-', '');
    insert into private.friend_invites (token, user_id) values (v_token, v_uid);
  end if;
  return v_token;
end;
$$;

-- Demande d'ami par pseudo exact. 10 tentatives par jour.
-- Renvoie {"result": "sent" | "already_sent" | "already_friends" | "accepted", "friendship_id": …}
--      ou {"error": "user_not_found" | "cannot_add_self" | "unavailable"}.
-- « unavailable » est volontairement neutre : blocage, ou la personne n'accepte
-- pas de demande de cette façon (réglage friend_requests_from).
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

  select p.id into v_target from public.profiles p where p.username = lower(trim(p_username));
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
      -- Même si elle a été refusée : on ne le révèle pas.
      return jsonb_build_object('result', 'already_sent', 'friendship_id', v_row.id);
    end if;
    -- L'autre m'avait déjà envoyé une demande : on devient amis.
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

-- Accepte une demande reçue. p_allow_auto_search : « peut me chercher sans
-- demander » (null = mon réglage par défaut).
create or replace function public.accept_friend_request(p_friendship_id uuid, p_allow_auto_search boolean default null)
returns void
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
  where f.id = p_friendship_id and f.addressee_id = v_uid and f.status = 'pending'
    and not private.is_friend_request_declined(f.id)
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'friend_request_not_found',
      detail = 'Demande introuvable ou déjà traitée.';
  end if;

  update public.friendships set status = 'accepted', responded_at = now() where id = v_row.id;
  perform private.init_friend_settings(v_uid, v_row.requester_id, p_allow_auto_search);
  perform private.init_friend_settings(v_row.requester_id, v_uid);
end;
$$;

-- Refus discret : rien ne change pour l'envoyeur, aucune notification.
create or replace function public.decline_friend_request(p_friendship_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  if not exists (
    select 1 from public.friendships f
    where f.id = p_friendship_id and f.addressee_id = v_uid and f.status = 'pending'
  ) then
    raise exception using errcode = 'P0001', message = 'friend_request_not_found',
      detail = 'Demande introuvable ou déjà traitée.';
  end if;
  insert into private.friend_request_declines (friendship_id) values (p_friendship_id)
  on conflict do nothing;
end;
$$;

-- Retire un ami (ou annule une demande envoyée), ferme les recherches et
-- efface les réglages par ami dans les deux sens.
create or replace function public.remove_friend(p_friend_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  perform private.close_open_searches(v_uid, p_friend_id);

  delete from public.friendships f
  where least(f.requester_id, f.addressee_id) = least(v_uid, p_friend_id)
    and greatest(f.requester_id, f.addressee_id) = greatest(v_uid, p_friend_id);

  delete from public.friend_settings fs
  where (fs.user_id = v_uid and fs.friend_id = p_friend_id)
     or (fs.user_id = p_friend_id and fs.friend_id = v_uid);
end;
$$;

-- Bloque : supprime l'amitié et les demandes, termine les recherches ;
-- plus aucune demande ni recherche possible dans un sens comme dans l'autre.
create or replace function public.block_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  if p_user_id = v_uid then
    raise exception using errcode = 'P0001', message = 'cannot_block_self',
      detail = 'Tu ne peux pas te bloquer toi-même.';
  end if;
  insert into public.blocks (blocker_id, blocked_id) values (v_uid, p_user_id) on conflict do nothing;
  perform public.remove_friend(p_user_id);
end;
$$;

create or replace function public.unblock_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  delete from public.blocks b where b.blocker_id = v_uid and b.blocked_id = p_user_id;
end;
$$;

-- « Cet ami peut me chercher sans demander » (mes réglages uniquement).
create or replace function public.set_friend_auto_search(p_friend_id uuid, p_allow boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  if not private.are_friends(v_uid, p_friend_id) then
    raise exception using errcode = 'P0001', message = 'not_friends',
      detail = 'Vous n''êtes pas amis.';
  end if;
  perform private.init_friend_settings(v_uid, p_friend_id, p_allow);
end;
$$;

-- Mes amis, avec le compteur de retrouvailles (masqué si l'ami a désactivé
-- show_found_count) et mon réglage « peut me chercher sans demander ».
create or replace function public.list_my_friends()
returns table (
  friendship_id uuid,
  friend_id uuid,
  display_name text,
  username text,
  avatar_color text,
  avatar_config jsonb,
  onboarded boolean,
  found_count integer,
  allow_auto_search boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    f.id,
    p.id,
    p.display_name,
    p.username,
    p.avatar_color,
    p.avatar_config,
    p.onboarded,
    case when coalesce(s.show_found_count, true) then f.found_count end,
    coalesce(fs.allow_auto_search, false)
  from public.friendships f
  join public.profiles p
    on p.id = case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end
  left join public.user_settings s on s.user_id = p.id
  left join public.friend_settings fs on fs.user_id = auth.uid() and fs.friend_id = p.id
  where f.status = 'accepted'
    and auth.uid() in (f.requester_id, f.addressee_id)
  order by p.display_name;
$$;

-- =============================================================================
-- 10. Fonctions : recherches
-- =============================================================================

-- Remplace la version précédente : blocage, mode fantôme, recherche
-- automatique et durée de session fixée par la PERSONNE CHERCHÉE (30 min max).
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
      -- La cible m'autorise : session active tout de suite (elle est prévenue par push).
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

-- Remplace la version précédente : durée = session_minutes de la personne
-- cherchée (celle qui accepte), 30 min max.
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

  select least(coalesce(s.session_minutes, 15), 30) into v_minutes
  from public.user_settings s where s.user_id = v_uid;

  update public.search_sessions
  set status = 'active', accepted_at = now(), expires_at = now() + make_interval(mins => coalesce(v_minutes, 15))
  where id = v_row.id
  returning * into v_row;

  return v_row;
end;
$$;

-- « On s'est retrouvés » : termine la session et compte UNE retrouvaille par
-- session (un second appel ne change rien).
create or replace function public.mark_found(p_session_id uuid)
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
  where s.id = p_session_id and v_uid in (s.requester_id, s.target_id)
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'search_not_found', detail = 'Recherche introuvable.';
  end if;
  if v_row.found_at is not null then
    return v_row;
  end if;
  if v_row.status <> 'active' then
    raise exception using errcode = 'P0001', message = 'search_not_active',
      detail = 'Cette recherche n''est plus active.';
  end if;

  update public.search_sessions
  set status = 'ended', ended_at = now(), ended_by = v_uid, found_at = now()
  where id = v_row.id
  returning * into v_row;

  update public.friendships f
  set found_count = f.found_count + 1
  where f.status = 'accepted'
    and least(f.requester_id, f.addressee_id) = least(v_row.requester_id, v_row.target_id)
    and greatest(f.requester_id, f.addressee_id) = greatest(v_row.requester_id, v_row.target_id);

  return v_row;
end;
$$;

-- =============================================================================
-- 11. Anciennes fonctions remplacées
-- =============================================================================
drop function public.add_friend_by_code(text);
drop function public.respond_friend_request(uuid, boolean);

-- =============================================================================
-- 12. Tâches planifiées
-- =============================================================================
select cron.schedule(
  'expire-friend-requests',
  '23 4 * * *',
  $cmd$delete from public.friendships where status = 'pending' and created_at < now() - interval '30 days'$cmd$
);
select cron.schedule(
  'purge-rate-limit-hits',
  '29 4 * * *',
  $cmd$delete from private.rate_limit_hits where created_at < now() - interval '2 days'$cmd$
);
select cron.schedule(
  'purge-friend-invites',
  '31 4 * * *',
  $cmd$delete from private.friend_invites where expires_at < now()$cmd$
);

-- =============================================================================
-- 13. Droits
-- =============================================================================
revoke execute on function private.create_user_settings() from public, anon, authenticated;
revoke execute on function private.is_blocked(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.consume_rate_limit(text, integer, interval) from public, anon, authenticated;
revoke execute on function private.init_friend_settings(uuid, uuid, boolean) from public, anon, authenticated;
revoke execute on function private.close_open_searches(uuid, uuid) from public, anon, authenticated;
-- Appelée par une politique RLS : doit rester exécutable par les utilisateurs connectés.
revoke execute on function private.is_friend_request_declined(uuid) from public, anon;
grant execute on function private.is_friend_request_declined(uuid) to authenticated;

revoke execute on function public.find_profile_by_username(text) from public, anon;
revoke execute on function public.is_username_available(text) from public, anon;
revoke execute on function public.create_friend_invite() from public, anon;
revoke execute on function public.send_friend_request(text, text) from public, anon;
revoke execute on function public.accept_friend_request(uuid, boolean) from public, anon;
revoke execute on function public.decline_friend_request(uuid) from public, anon;
revoke execute on function public.remove_friend(uuid) from public, anon;
revoke execute on function public.block_user(uuid) from public, anon;
revoke execute on function public.unblock_user(uuid) from public, anon;
revoke execute on function public.set_friend_auto_search(uuid, boolean) from public, anon;
revoke execute on function public.list_my_friends() from public, anon;
revoke execute on function public.create_search(uuid) from public, anon;
revoke execute on function public.accept_search(uuid) from public, anon;
revoke execute on function public.mark_found(uuid) from public, anon;

grant execute on function public.find_profile_by_username(text) to authenticated;
grant execute on function public.is_username_available(text) to authenticated;
grant execute on function public.create_friend_invite() to authenticated;
grant execute on function public.send_friend_request(text, text) to authenticated;
grant execute on function public.accept_friend_request(uuid, boolean) to authenticated;
grant execute on function public.decline_friend_request(uuid) to authenticated;
grant execute on function public.remove_friend(uuid) to authenticated;
grant execute on function public.block_user(uuid) to authenticated;
grant execute on function public.unblock_user(uuid) to authenticated;
grant execute on function public.set_friend_auto_search(uuid, boolean) to authenticated;
grant execute on function public.list_my_friends() to authenticated;
grant execute on function public.create_search(uuid) to authenticated;
grant execute on function public.accept_search(uuid) to authenticated;
grant execute on function public.mark_found(uuid) to authenticated;

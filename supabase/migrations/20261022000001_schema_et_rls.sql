-- =============================================================================
-- Retrouve-moi — Prompt 1 : schéma des tables + sécurité RLS
-- =============================================================================
-- Principe : les clients (PWA) peuvent LIRE leurs propres données via l'API,
-- mais toute ÉCRITURE passe par des fonctions RPC (migration 2) qui
-- appliquent les règles métier. Seul le nom affiché du profil est modifiable
-- directement.
-- =============================================================================

-- Schéma interne : non exposé par l'API REST, contient les fonctions utilitaires.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
-- Les politiques RLS appellent certaines fonctions de ce schéma : il faut l'usage.
grant usage on schema private to authenticated;

-- -----------------------------------------------------------------------------
-- Types
-- -----------------------------------------------------------------------------
create type public.friendship_status as enum ('pending', 'accepted');

create type public.search_status as enum (
  'pending',   -- demande envoyée, en attente de réponse
  'active',    -- acceptée : partage de position en cours
  'refused',   -- refusée par la personne recherchée
  'cancelled', -- annulée par le demandeur avant réponse
  'ended',     -- terminée manuellement par l'un des deux
  'expired'    -- pas de réponse à temps, ou durée maximale atteinte
);

-- -----------------------------------------------------------------------------
-- Utilitaires
-- -----------------------------------------------------------------------------
-- Code ami de 8 caractères, sans caractères ambigus (0/O, 1/I/L).
create or replace function private.generate_friend_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  code text;
begin
  loop
    code := '';
    for i in 1..8 loop
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.profiles p where p.friend_code = code);
  end loop;
  return code;
end;
$$;

create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- profiles : un profil public par utilisateur (anonyme ou email)
-- -----------------------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default 'Anonyme'
               check (char_length(trim(display_name)) between 1 and 40),
  friend_code  text not null unique default private.generate_friend_code(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

-- Création automatique du profil à l'inscription (y compris anonyme).
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(left(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), 40), 'Anonyme')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- -----------------------------------------------------------------------------
-- friendships : une seule ligne par paire d'utilisateurs
-- -----------------------------------------------------------------------------
create table public.friendships (
  id            uuid primary key default gen_random_uuid(),
  requester_id  uuid not null references public.profiles (id) on delete cascade,
  addressee_id  uuid not null references public.profiles (id) on delete cascade,
  status        public.friendship_status not null default 'pending',
  created_at    timestamptz not null default now(),
  responded_at  timestamptz,
  constraint friendships_not_self check (requester_id <> addressee_id)
);

-- Empêche A→B et B→A en double.
create unique index friendships_pair_key
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index friendships_requester_idx on public.friendships (requester_id);
create index friendships_addressee_idx on public.friendships (addressee_id);

-- -----------------------------------------------------------------------------
-- search_sessions : une « recherche » entre deux amis
-- -----------------------------------------------------------------------------
create table public.search_sessions (
  id            uuid primary key default gen_random_uuid(),
  requester_id  uuid not null references public.profiles (id) on delete cascade,
  target_id     uuid not null references public.profiles (id) on delete cascade,
  status        public.search_status not null default 'pending',
  created_at    timestamptz not null default now(),
  -- En attente : 5 min pour répondre. Une fois active : repoussé à +2 h (voir accept_search).
  expires_at    timestamptz not null default now() + interval '5 minutes',
  accepted_at   timestamptz,
  ended_at      timestamptz,
  ended_by      uuid references public.profiles (id) on delete set null,
  constraint search_sessions_not_self check (requester_id <> target_id)
);

-- Une seule recherche ouverte (en attente ou active) par paire d'amis.
create unique index search_sessions_one_open_per_pair
  on public.search_sessions (least(requester_id, target_id), greatest(requester_id, target_id))
  where status in ('pending', 'active');
create index search_sessions_requester_idx on public.search_sessions (requester_id, created_at desc);
create index search_sessions_target_idx on public.search_sessions (target_id, created_at desc);
create index search_sessions_open_expiry_idx on public.search_sessions (expires_at)
  where status in ('pending', 'active');

-- -----------------------------------------------------------------------------
-- push_subscriptions : abonnements Web Push (un par navigateur/appareil)
-- -----------------------------------------------------------------------------
create table public.push_subscriptions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  endpoint      text not null unique,
  p256dh        text not null,
  auth          text not null,
  user_agent    text,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz
);

create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

-- -----------------------------------------------------------------------------
-- Droits : lecture via RLS, écriture uniquement via RPC
-- -----------------------------------------------------------------------------
revoke all on public.profiles, public.friendships, public.search_sessions, public.push_subscriptions
  from anon, authenticated;

grant select on public.profiles, public.friendships, public.search_sessions, public.push_subscriptions
  to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant delete on public.push_subscriptions to authenticated;

grant all on public.profiles, public.friendships, public.search_sessions, public.push_subscriptions
  to service_role;

revoke execute on function private.generate_friend_code() from public, anon, authenticated;
revoke execute on function private.set_updated_at() from public, anon, authenticated;
revoke execute on function private.handle_new_user() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.search_sessions enable row level security;
alter table public.push_subscriptions enable row level security;

-- profiles : je vois mon profil et ceux des personnes avec qui j'ai un lien
-- d'amitié (accepté ou en attente, pour afficher le nom dans la demande).
create policy "profiles_select_self_and_friends"
  on public.profiles for select
  to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1
      from public.friendships f
      where (f.requester_id = (select auth.uid()) and f.addressee_id = profiles.id)
         or (f.addressee_id = (select auth.uid()) and f.requester_id = profiles.id)
    )
  );

create policy "profiles_update_self"
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- friendships : visibles uniquement par les deux personnes concernées.
create policy "friendships_select_participant"
  on public.friendships for select
  to authenticated
  using ((select auth.uid()) in (requester_id, addressee_id));

-- search_sessions : visibles uniquement par les deux participants.
create policy "search_sessions_select_participant"
  on public.search_sessions for select
  to authenticated
  using ((select auth.uid()) in (requester_id, target_id));

-- push_subscriptions : chacun gère uniquement ses propres abonnements.
create policy "push_subscriptions_select_own"
  on public.push_subscriptions for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "push_subscriptions_delete_own"
  on public.push_subscriptions for delete
  to authenticated
  using (user_id = (select auth.uid()));

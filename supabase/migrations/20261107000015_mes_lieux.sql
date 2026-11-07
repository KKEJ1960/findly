-- =============================================================================
-- Findly — migration 15 : « Mes lieux » (fanions)
-- =============================================================================
-- Un utilisateur marque des lieux (fanions) et peut les partager avec des amis.
--   - places       : mes lieux. Privés : seul le propriétaire les lit et les modifie ;
--                    un ami destinataire d'un partage peut seulement les LIRE.
--   - place_shares : partages (propriétaire → ami accepté). Retirés automatiquement
--                    à la suppression du lieu, de l'amitié, ou en cas de blocage.
--   - record_visit : +1 visite, au plus une fois par heure et par lieu (propriétaire).
--   - place_route_access : itinéraires « Y retourner » via l'Edge Function route.
--   - 200 lieux maximum par utilisateur ; comptes complets seulement.
--
-- Photos : seulement photo_public_id (Cloudinary), imposé par la base :
-- findly/{user_id}/{place_id}/photo. Jamais d'URL ni de chemin stocké.
--
-- Nouveaux codes d'erreur : places_limit, place_not_found, not_friends.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------
create table public.places (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name            text not null constraint places_name_length check (char_length(trim(name)) between 1 and 40 and char_length(name) <= 40),
  note            text not null default '' constraint places_note_length check (char_length(note) <= 200),
  icon            text not null default 'flag'
                  constraint places_icon check (icon in ('home', 'food', 'coffee', 'park', 'shop', 'heart', 'star', 'flag', 'work', 'sport')),
  color           text not null default '#FF5A1F'
                  constraint places_color check (color in ('#FF5A1F', '#3EE0B0', '#F2C94C', '#8FB8FF', '#FFAFB9', '#F7F2EA')),
  lat             double precision not null constraint places_lat check (lat between -90 and 90),
  lng             double precision not null constraint places_lng check (lng between -180 and 180),
  accuracy_m      real constraint places_accuracy check (accuracy_m is null or (accuracy_m >= 0 and accuracy_m <= 100000)),
  photo_public_id text,
  visits_count    integer not null default 0,
  created_at      timestamptz not null default now(),
  last_visited_at timestamptz,
  -- L'identifiant Cloudinary est imposé : impossible de pointer vers la photo d'un autre.
  constraint places_photo_public_id check (
    photo_public_id is null or photo_public_id = 'findly/' || user_id::text || '/' || id::text || '/photo'
  )
);

create index places_user_idx on public.places (user_id, created_at desc);

create table public.place_shares (
  place_id    uuid not null references public.places (id) on delete cascade,
  shared_with uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (place_id, shared_with)
);

create index place_shares_shared_with_idx on public.place_shares (shared_with, created_at desc);

-- -----------------------------------------------------------------------------
-- 2. Aides (security definer : évitent la récursion entre les deux politiques)
-- -----------------------------------------------------------------------------
create or replace function private.owns_place(p_place_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.places p where p.id = p_place_id and p.user_id = (select auth.uid()));
$$;

create or replace function private.place_shared_with_me(p_place_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.place_shares s
    where s.place_id = p_place_id and s.shared_with = (select auth.uid())
  );
$$;

-- Ami accepté, non bloqué, et pas moi-même.
create or replace function private.can_share_place_with(p_friend_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_friend_id <> (select auth.uid())
     and private.are_friends((select auth.uid()), p_friend_id)
     and not private.is_blocked((select auth.uid()), p_friend_id);
$$;

revoke execute on function private.can_share_place_with(uuid) from public, anon;
grant execute on function private.can_share_place_with(uuid) to authenticated;
revoke execute on function private.owns_place(uuid) from public, anon;
revoke execute on function private.place_shared_with_me(uuid) from public, anon;
grant execute on function private.owns_place(uuid) to authenticated;
grant execute on function private.place_shared_with_me(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Droits et RLS
-- -----------------------------------------------------------------------------
alter table public.places enable row level security;
alter table public.place_shares enable row level security;

revoke all on public.places from anon, authenticated;
revoke all on public.place_shares from anon, authenticated;

-- Colonnes modifiables par l'app (jamais visits_count, last_visited_at, user_id, created_at).
grant select, delete on public.places to authenticated;
grant insert (name, note, icon, color, lat, lng, accuracy_m) on public.places to authenticated;
grant update (name, note, icon, color, lat, lng, accuracy_m, photo_public_id) on public.places to authenticated;

grant select, delete on public.place_shares to authenticated;
grant insert (place_id, shared_with) on public.place_shares to authenticated;

create policy "places_select_owner_or_shared" on public.places
  for select to authenticated
  using (user_id = (select auth.uid()) or private.place_shared_with_me(id));

create policy "places_insert_owner" on public.places
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "places_update_owner" on public.places
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "places_delete_owner" on public.places
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- Le propriétaire voit et gère ses partages ; le destinataire lit les siens.
create policy "place_shares_select_owner_or_recipient" on public.place_shares
  for select to authenticated
  using (shared_with = (select auth.uid()) or private.owns_place(place_id));

-- Partage seulement vers un ami accepté, non bloqué, et jamais vers soi-même.
create policy "place_shares_insert_owner_to_friend" on public.place_shares
  for insert to authenticated
  with check (
    private.owns_place(place_id)
    and private.can_share_place_with(shared_with)
  );

create policy "place_shares_delete_owner" on public.place_shares
  for delete to authenticated
  using (private.owns_place(place_id));

-- -----------------------------------------------------------------------------
-- 4. Création : compte complet, 200 lieux maximum
-- -----------------------------------------------------------------------------
create or replace function private.check_place_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid(); -- compte complet (non anonyme, onboardé)
begin
  if new.user_id is distinct from v_uid then
    raise exception using errcode = 'P0001', message = 'forbidden', detail = 'Ce lieu ne t''appartient pas.';
  end if;
  -- Verrou par utilisateur : deux créations simultanées ne dépassent pas la limite.
  perform pg_advisory_xact_lock(hashtextextended('places:' || v_uid::text, 0));
  if (select count(*) from public.places p where p.user_id = v_uid) >= 200 then
    raise exception using errcode = 'P0001', message = 'places_limit',
      detail = 'Tu as déjà 200 lieux. Supprimes-en un pour en planter un nouveau.';
  end if;
  new.name := trim(new.name);
  new.note := trim(coalesce(new.note, ''));
  new.photo_public_id := null;
  new.visits_count := 0;
  new.last_visited_at := null;
  new.created_at := now();
  return new;
end;
$$;

revoke execute on function private.check_place_insert() from public, anon, authenticated;

create trigger places_check_insert
  before insert on public.places
  for each row execute function private.check_place_insert();

create or replace function private.clean_place_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.name := trim(new.name);
  new.note := trim(coalesce(new.note, ''));
  return new;
end;
$$;

revoke execute on function private.clean_place_update() from public, anon, authenticated;

create trigger places_clean_update
  before update on public.places
  for each row execute function private.clean_place_update();

-- -----------------------------------------------------------------------------
-- 5. Partages retirés : fin d'amitié (retrait, refus, blocage) dans les deux sens
-- -----------------------------------------------------------------------------
create or replace function private.drop_place_shares_between(p_a uuid, p_b uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.place_shares s
  using public.places p
  where p.id = s.place_id
    and ((p.user_id = p_a and s.shared_with = p_b) or (p.user_id = p_b and s.shared_with = p_a));
$$;

revoke execute on function private.drop_place_shares_between(uuid, uuid) from public, anon, authenticated;

create or replace function private.on_friendship_gone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform private.drop_place_shares_between(old.requester_id, old.addressee_id);
    return old;
  end if;
  if old.status = 'accepted' and new.status is distinct from 'accepted' then
    perform private.drop_place_shares_between(old.requester_id, old.addressee_id);
  end if;
  return new;
end;
$$;

revoke execute on function private.on_friendship_gone() from public, anon, authenticated;

create trigger friendships_drop_place_shares
  after delete or update of status on public.friendships
  for each row execute function private.on_friendship_gone();

create or replace function private.on_block()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.drop_place_shares_between(new.blocker_id, new.blocked_id);
  return new;
end;
$$;

revoke execute on function private.on_block() from public, anon, authenticated;

create trigger blocks_drop_place_shares
  after insert on public.blocks
  for each row execute function private.on_block();

-- -----------------------------------------------------------------------------
-- 6. Visites : +1 au plus une fois par heure et par lieu (propriétaire seulement)
-- -----------------------------------------------------------------------------
create or replace function public.record_visit(p_place_id uuid)
returns table (counted boolean, visits_count integer, last_visited_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_place public.places;
begin
  select * into v_place from public.places p where p.id = p_place_id and p.user_id = v_uid for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'place_not_found', detail = 'Ce lieu n''existe pas ou ne t''appartient pas.';
  end if;

  if v_place.last_visited_at is not null and v_place.last_visited_at > now() - interval '1 hour' then
    return query select false, v_place.visits_count, v_place.last_visited_at;
    return;
  end if;

  update public.places p
  set visits_count = p.visits_count + 1, last_visited_at = now()
  where p.id = p_place_id
  returning p.visits_count, p.last_visited_at into v_place.visits_count, v_place.last_visited_at;

  return query select true, v_place.visits_count, v_place.last_visited_at;
end;
$$;

revoke execute on function public.record_visit(uuid) from public, anon;
grant execute on function public.record_visit(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 7. Itinéraires « Y retourner » (appelée par l'Edge Function route avec le jeton
--    de l'utilisateur). p_place_id null : géocodage inverse pour nommer un nouveau
--    fanion. Sinon : propriétaire OU destinataire d'un partage. Même limite que les
--    recherches : 60 calculs réels par heure (compteur « route » partagé).
-- -----------------------------------------------------------------------------
create or replace function public.place_route_access(p_place_id uuid, p_consume boolean default true)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  if p_place_id is not null and not exists (
    select 1 from public.places p
    where p.id = p_place_id
      and (p.user_id = v_uid
           or exists (select 1 from public.place_shares s where s.place_id = p.id and s.shared_with = v_uid))
  ) then
    raise exception using errcode = 'P0001', message = 'place_not_found',
      detail = 'Ce lieu n''existe pas ou ne t''est pas partagé.';
  end if;

  if p_consume then
    perform private.consume_rate_limit('route', 60, interval '1 hour');
  end if;
  return true;
end;
$$;

revoke execute on function public.place_route_access(uuid, boolean) from public, anon;
grant execute on function public.place_route_access(uuid, boolean) to authenticated;

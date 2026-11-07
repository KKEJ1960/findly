-- =============================================================================
-- Findly — migration 19 : statistiques et trophées
-- =============================================================================
-- L'historique des recherches est effacé après 30 jours : les compteurs utiles aux
-- badges et aux statistiques sont gardés à part, sans AUCUNE position.
--   - user_stats  : retrouvailles (total, rapides < 5 min, record), distance guidée.
--   - place_visits : date de chaque visite comptée (lieu du mois, séries, lève-tôt).
-- Lecture : chacun ne lit que ses propres lignes. Écriture : uniquement par la base
-- (déclencheur de mark_found, record_visit) et par add_guided_trip (plafonnée).
-- Tout est supprimé avec le compte (on delete cascade).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Compteurs par utilisateur
-- -----------------------------------------------------------------------------
create table public.user_stats (
  user_id            uuid primary key references public.profiles (id) on delete cascade,
  found_total        integer not null default 0,
  found_fast         integer not null default 0,
  best_found_seconds integer,
  guided_meters      bigint not null default 0,
  guided_trips       integer not null default 0,
  updated_at         timestamptz not null default now()
);

alter table public.user_stats enable row level security;
revoke all on public.user_stats from anon, authenticated;
grant select on public.user_stats to authenticated;

create policy "user_stats_select_own" on public.user_stats
  for select to authenticated using (user_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- 2. Retrouvailles : comptées pour les deux participants quand found_at est posé
-- -----------------------------------------------------------------------------
create or replace function private.count_found()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seconds integer := case when new.accepted_at is not null
    then greatest(0, extract(epoch from (new.found_at - new.accepted_at))::integer) end;
  v_user uuid;
begin
  foreach v_user in array array[new.requester_id, new.target_id] loop
    insert into public.user_stats as s (user_id, found_total, found_fast, best_found_seconds, updated_at)
    values (v_user, 1, case when v_seconds <= 300 then 1 else 0 end, v_seconds, now())
    on conflict (user_id) do update
      set found_total = s.found_total + 1,
          found_fast = s.found_fast + case when v_seconds <= 300 then 1 else 0 end,
          best_found_seconds = case
            when v_seconds is null then s.best_found_seconds
            when s.best_found_seconds is null then v_seconds
            else least(s.best_found_seconds, v_seconds) end,
          updated_at = now();
  end loop;
  return new;
end;
$$;

revoke execute on function private.count_found() from public, anon, authenticated;

create trigger search_sessions_count_found
  after update of found_at on public.search_sessions
  for each row
  when (old.found_at is null and new.found_at is not null)
  execute function private.count_found();

-- Reprise de l'historique encore présent (30 derniers jours).
insert into public.user_stats (user_id, found_total, found_fast, best_found_seconds)
select u.user_id, count(*),
       count(*) filter (where u.seconds <= 300),
       min(u.seconds)
from (
  select x.user_id, greatest(0, extract(epoch from (s.found_at - s.accepted_at))::integer) as seconds
  from public.search_sessions s
  cross join lateral (values (s.requester_id), (s.target_id)) as x (user_id)
  where s.found_at is not null
) u
join public.profiles p on p.id = u.user_id
group by u.user_id
on conflict (user_id) do nothing;

-- -----------------------------------------------------------------------------
-- 3. Distance parcourue en guidage (un total, jamais de position)
-- -----------------------------------------------------------------------------
create or replace function public.add_guided_trip(p_meters integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_meters integer := least(greatest(coalesce(p_meters, 0), 0), 100000); -- 100 km au plus par trajet
begin
  if v_meters < 30 then
    return;
  end if;
  perform private.consume_rate_limit('guided_trip', 60, interval '1 day');
  insert into public.user_stats as s (user_id, guided_meters, guided_trips, updated_at)
  values (v_uid, v_meters, 1, now())
  on conflict (user_id) do update
    set guided_meters = s.guided_meters + v_meters,
        guided_trips = s.guided_trips + 1,
        updated_at = now();
end;
$$;

revoke execute on function public.add_guided_trip(integer) from public, anon;
grant execute on function public.add_guided_trip(integer) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Dates des visites (lieu du mois, séries, lève-tôt / oiseau de nuit)
-- -----------------------------------------------------------------------------
create table public.place_visits (
  id         bigint generated always as identity primary key,
  place_id   uuid not null references public.places (id) on delete cascade,
  visited_at timestamptz not null default now()
);

create index place_visits_place_idx on public.place_visits (place_id, visited_at desc);

alter table public.place_visits enable row level security;
revoke all on public.place_visits from anon, authenticated;
grant select on public.place_visits to authenticated;

create policy "place_visits_select_owner" on public.place_visits
  for select to authenticated using (private.owns_place(place_id));

-- record_visit enregistre aussi la date de chaque visite comptée.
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

  insert into public.place_visits (place_id, visited_at) values (p_place_id, v_place.last_visited_at);

  return query select true, v_place.visits_count, v_place.last_visited_at;
end;
$$;

revoke execute on function public.record_visit(uuid) from public, anon;
grant execute on function public.record_visit(uuid) to authenticated;

-- Reprise : la dernière visite connue de chaque lieu.
insert into public.place_visits (place_id, visited_at)
select p.id, p.last_visited_at from public.places p where p.last_visited_at is not null;

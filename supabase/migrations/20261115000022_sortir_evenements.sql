-- =============================================================================
-- Findly — migration 22 : « Sortir » (événements autour de moi)
-- =============================================================================
-- 1. public.events : événements publics (OpenAgenda, DATAtourisme, plus tard les
--    commerçants). Remplie UNIQUEMENT par l'Edge Function events-sync (service_role).
-- 2. events_near() : « que faire autour de moi » ; la position sert à la recherche
--    et n'est jamais enregistrée.
-- 3. « Viens avec moi » : invitations entre amis (event_invites) + notifications.
-- 4. Mes lieux me préviennent : un événement à moins de 150 m d'un de mes fanions
--    → notification (au plus 3 par 24 h, entre 9 h et 21 h, une seule fois par événement).
--    Rien n'est jamais révélé à l'organisateur : qui a enregistré quoi reste privé.
-- 5. Tâches planifiées : synchronisation des sources, notifications, ménage.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Événements
-- -----------------------------------------------------------------------------
create table public.events (
  id                uuid primary key default gen_random_uuid(),
  source            text not null constraint events_source check (source in ('openagenda', 'datatourisme', 'pro')),
  source_id         text not null,
  title             text not null constraint events_title check (char_length(title) between 1 and 200),
  summary           text not null default '' constraint events_summary check (char_length(summary) <= 1000),
  category          text not null default 'other'
                    constraint events_category check (category in ('music', 'food', 'market', 'culture', 'sport', 'family', 'party', 'nature', 'other')),
  -- Prochain créneau à venir (les événements récurrents sont mis à jour à chaque synchronisation).
  starts_at         timestamptz not null,
  ends_at           timestamptz not null,
  -- Créneaux à venir [[début, fin], …] (60 au plus), pour avancer au suivant.
  slots             jsonb not null default '[]'::jsonb,
  lat               double precision not null constraint events_lat check (lat between -90 and 90),
  lng               double precision not null constraint events_lng check (lng between -180 and 180),
  venue             text not null default '',
  address           text not null default '',
  city              text not null default '',
  image_url         text,
  image_credits     text,
  link              text,
  is_free           boolean,
  price_text        text,
  -- Attribution obligatoire (Licence Ouverte) : source et date de mise à jour.
  licensor          text,
  licensor_url      text,
  source_updated_at timestamptz,
  -- 1 prévu, 2 reporté (nouvelle date), 4 repoussé, 5 complet, 6 annulé.
  status            smallint not null default 1,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint events_source_unique unique (source, source_id),
  constraint events_dates check (ends_at >= starts_at)
);

create index events_ends_idx on public.events (ends_at);
create index events_starts_idx on public.events (starts_at);
create index events_geo_idx on public.events (lat, lng);

alter table public.events enable row level security;
revoke all on public.events from anon, authenticated;
grant select on public.events to authenticated;
grant all on public.events to service_role;

-- Données publiques : lisibles par tout utilisateur connecté, jamais modifiables par l'app.
create policy "events_select_all" on public.events
  for select to authenticated
  using (true);

-- Où en est la synchronisation de chaque source (curseur « mis à jour depuis »).
create table public.events_sync_state (
  source      text primary key,
  cursor_at   timestamptz,
  last_run_at timestamptz,
  last_count  integer not null default 0,
  last_error  text
);
alter table public.events_sync_state enable row level security;
revoke all on public.events_sync_state from anon, authenticated;
grant all on public.events_sync_state to service_role;

-- -----------------------------------------------------------------------------
-- 2. « Que faire autour de moi »
-- -----------------------------------------------------------------------------
create or replace function public.events_near(
  p_lat double precision,
  p_lng double precision,
  p_radius_m integer default 5000,
  p_from timestamptz default now(),
  p_to timestamptz default now() + interval '7 days',
  p_category text default null,
  p_limit integer default 60
)
returns table (
  id uuid, source text, title text, summary text, category text,
  starts_at timestamptz, ends_at timestamptz, lat double precision, lng double precision,
  venue text, address text, city text, image_url text, image_credits text, link text,
  is_free boolean, price_text text, licensor text, licensor_url text,
  source_updated_at timestamptz, status smallint, distance_m integer
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_radius double precision := least(greatest(coalesce(p_radius_m, 5000), 50), 50000);
  v_limit integer := least(greatest(coalesce(p_limit, 60), 1), 100);
  v_from timestamptz := coalesce(p_from, now());
  v_to timestamptz := least(coalesce(p_to, now() + interval '7 days'), coalesce(p_from, now()) + interval '31 days');
  v_dlat double precision;
  v_dlng double precision;
begin
  if auth.uid() is null then
    raise exception using errcode = 'P0001', message = 'not_authenticated', detail = 'Vous devez être connecté.';
  end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception using errcode = 'P0001', message = 'invalid_position', detail = 'Position invalide.';
  end if;
  v_dlat := v_radius / 111320.0;
  v_dlng := v_radius / (111320.0 * greatest(cos(radians(p_lat)), 0.2));

  return query
  select e.id, e.source, e.title, e.summary, e.category, e.starts_at, e.ends_at, e.lat, e.lng,
         e.venue, e.address, e.city, e.image_url, e.image_credits, e.link, e.is_free, e.price_text,
         e.licensor, e.licensor_url, e.source_updated_at, e.status, d.m as distance_m
  from public.events e
  cross join lateral (
    select round(2 * 6371000 * asin(sqrt(
      power(sin(radians(e.lat - p_lat) / 2), 2)
      + cos(radians(p_lat)) * cos(radians(e.lat)) * power(sin(radians(e.lng - p_lng) / 2), 2)
    )))::integer as m
  ) d
  where e.lat between p_lat - v_dlat and p_lat + v_dlat
    and e.lng between p_lng - v_dlng and p_lng + v_dlng
    and e.ends_at > v_from
    and e.starts_at < v_to
    and e.status <> 6
    and (p_category is null or e.category = p_category)
    and d.m <= v_radius
  order by e.starts_at, d.m
  limit v_limit;
end;
$$;

revoke execute on function public.events_near(double precision, double precision, integer, timestamptz, timestamptz, text, integer) from public, anon;
grant execute on function public.events_near(double precision, double precision, integer, timestamptz, timestamptz, text, integer) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. « Viens avec moi »
-- -----------------------------------------------------------------------------
create table public.event_invites (
  id           uuid primary key default gen_random_uuid(),
  event_id     uuid not null references public.events (id) on delete cascade,
  from_id      uuid not null references public.profiles (id) on delete cascade,
  to_id        uuid not null references public.profiles (id) on delete cascade,
  status       text not null default 'pending' constraint event_invites_status check (status in ('pending', 'going', 'declined')),
  created_at   timestamptz not null default now(),
  responded_at timestamptz,
  constraint event_invites_unique unique (event_id, from_id, to_id),
  constraint event_invites_not_self check (from_id <> to_id)
);

create index event_invites_to_idx on public.event_invites (to_id, created_at desc);
create index event_invites_from_idx on public.event_invites (from_id, created_at desc);

alter table public.event_invites enable row level security;
revoke all on public.event_invites from anon, authenticated;
-- Lecture seulement : on invite et on répond par les fonctions ci-dessous.
grant select on public.event_invites to authenticated;
grant all on public.event_invites to service_role;

create policy "event_invites_select_mine" on public.event_invites
  for select to authenticated
  using ((select auth.uid()) in (from_id, to_id));

/** Invite des amis à un événement ; renvoie le nombre de nouvelles invitations. */
create or replace function public.invite_to_event(p_event_id uuid, p_friend_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_friend uuid;
  v_count integer := 0;
  v_rows integer;
begin
  if p_friend_ids is null or cardinality(p_friend_ids) = 0 then
    return 0;
  end if;
  if cardinality(p_friend_ids) > 20 then
    raise exception using errcode = 'P0001', message = 'too_many', detail = 'Tu peux inviter 20 amis à la fois au maximum.';
  end if;
  if not exists (select 1 from public.events e where e.id = p_event_id and e.ends_at > now() and e.status <> 6) then
    raise exception using errcode = 'P0001', message = 'event_not_found', detail = 'Cet événement est terminé ou annulé.';
  end if;
  perform private.consume_rate_limit('event_invite', 30, interval '1 hour');

  foreach v_friend in array p_friend_ids loop
    if v_friend <> v_uid and private.are_friends(v_uid, v_friend) and not private.is_blocked(v_uid, v_friend) then
      insert into public.event_invites (event_id, from_id, to_id)
      values (p_event_id, v_uid, v_friend)
      on conflict (event_id, from_id, to_id) do nothing;
      get diagnostics v_rows = row_count;
      v_count := v_count + v_rows;
    end if;
  end loop;
  return v_count;
end;
$$;

revoke execute on function public.invite_to_event(uuid, uuid[]) from public, anon;
grant execute on function public.invite_to_event(uuid, uuid[]) to authenticated;

/** « J'y vais » / « Pas cette fois ». */
create or replace function public.respond_event_invite(p_invite_id uuid, p_going boolean)
returns public.event_invites
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_invite public.event_invites;
begin
  update public.event_invites i
     set status = case when p_going then 'going' else 'declined' end,
         responded_at = now()
   where i.id = p_invite_id and i.to_id = v_uid
  returning * into v_invite;
  if not found then
    raise exception using errcode = 'P0001', message = 'invite_not_found', detail = 'Invitation introuvable.';
  end if;
  return v_invite;
end;
$$;

revoke execute on function public.respond_event_invite(uuid, boolean) from public, anon;
grant execute on function public.respond_event_invite(uuid, boolean) to authenticated;

-- Notifications des invitations (même mécanisme que les partages de lieux).
create or replace function private.enqueue_event_invite_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.events;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;
  select * into v_event from public.events e where e.id = new.event_id;
  if not found then
    return new;
  end if;
  perform private.post_push(
    tg_op,
    'event_invites',
    jsonb_build_object(
      'id', new.id,
      'event_id', new.event_id,
      'from_id', new.from_id,
      'to_id', new.to_id,
      'status', new.status,
      'title', v_event.title,
      'starts_at', v_event.starts_at
    ),
    null
  );
  return new;
end;
$$;

revoke execute on function private.enqueue_event_invite_push() from public, anon, authenticated;

create trigger event_invites_push
  after insert or update on public.event_invites
  for each row execute function private.enqueue_event_invite_push();

-- -----------------------------------------------------------------------------
-- 4. Mes lieux me préviennent
-- -----------------------------------------------------------------------------
alter table public.places add column notify_events boolean not null default true;
grant update (notify_events) on public.places to authenticated;
create index places_events_lat_idx on public.places (lat) where notify_events;

alter table public.user_settings add column notify_events boolean not null default true;
grant update (notify_events) on public.user_settings to authenticated;

create table private.event_notifications (
  user_id  uuid not null references public.profiles (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  place_id uuid references public.places (id) on delete set null,
  sent_at  timestamptz not null default now(),
  primary key (user_id, event_id)
);
create index event_notifications_recent_idx on private.event_notifications (user_id, sent_at desc);

-- Événements dans les 1 h à 30 h, à moins de ~150 m d'un fanion dont l'alerte est active.
create or replace function private.notify_place_events()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hour integer := extract(hour from now() at time zone 'Europe/Paris');
  v_row record;
  v_count integer := 0;
begin
  -- Jamais la nuit ni trop tôt.
  if v_hour < 9 or v_hour >= 21 then
    return 0;
  end if;

  for v_row in
    with candidates as (
      select distinct on (p.user_id, e.id)
             p.user_id, e.id as event_id, p.id as place_id, p.name as place_name, e.title, e.starts_at
      from public.events e
      join public.places p
        on p.notify_events
       and p.lat between e.lat - 0.00135 and e.lat + 0.00135
       and p.lng between e.lng - 0.00135 / greatest(cos(radians(e.lat)), 0.2)
                     and e.lng + 0.00135 / greatest(cos(radians(e.lat)), 0.2)
      join public.user_settings s on s.user_id = p.user_id and s.notify_events
      where e.status <> 6
        and e.starts_at between now() + interval '1 hour' and now() + interval '30 hours'
        and not exists (
          select 1 from private.event_notifications n where n.user_id = p.user_id and n.event_id = e.id
        )
      order by p.user_id, e.id, p.created_at
    ),
    ranked as (
      select c.*,
             row_number() over (partition by c.user_id order by c.starts_at) as rn,
             (select count(*) from private.event_notifications n
               where n.user_id = c.user_id and n.sent_at > now() - interval '24 hours') as already
      from candidates c
    )
    select * from ranked where rn + already <= 3
  loop
    insert into private.event_notifications (user_id, event_id, place_id)
    values (v_row.user_id, v_row.event_id, v_row.place_id)
    on conflict do nothing;
    perform private.post_push(
      'INSERT',
      'event_matches',
      jsonb_build_object(
        'user_id', v_row.user_id,
        'event_id', v_row.event_id,
        'place_id', v_row.place_id,
        'place_name', v_row.place_name,
        'title', v_row.title,
        'starts_at', v_row.starts_at
      ),
      null
    );
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke execute on function private.notify_place_events() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. Tâches planifiées
-- -----------------------------------------------------------------------------
/** Appelle l'Edge Function events-sync (mêmes secrets Vault que les notifications). */
create or replace function private.request_events_sync()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project_url text;
  v_secret text;
begin
  select ds.decrypted_secret into v_project_url from vault.decrypted_secrets ds where ds.name = 'project_url';
  select ds.decrypted_secret into v_secret from vault.decrypted_secrets ds where ds.name = 'push_webhook_secret';
  if v_project_url is null or v_secret is null then
    raise log 'request_events_sync: secrets Vault absents, synchronisation ignorée';
    return;
  end if;
  perform net.http_post(
    url := rtrim(v_project_url, '/') || '/functions/v1/events-sync',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 5000
  );
end;
$$;

revoke execute on function private.request_events_sync() from public, anon, authenticated;

/** Événement récurrent dont le créneau est passé : on passe au créneau suivant. */
create or replace function private.advance_event_slots()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.events e
     set starts_at = n.b, ends_at = n.e
    from (
      select ev.id, (x->>0)::timestamptz as b, (x->>1)::timestamptz as e,
             row_number() over (partition by ev.id order by (x->>0)::timestamptz) as rn
      from public.events ev
      cross join lateral jsonb_array_elements(ev.slots) x
      where ev.ends_at < now() and (x->>1)::timestamptz > now()
    ) n
   where n.id = e.id and n.rn = 1;
$$;

revoke execute on function private.advance_event_slots() from public, anon, authenticated;

-- Synchronisation toutes les 2 heures, créneau suivant (à :10) et notifications (à :20)
-- toutes les heures, ménage chaque nuit (événements terminés depuis plus d'un jour).
select cron.schedule('events-sync', '5 */2 * * *', 'select private.request_events_sync()');
select cron.schedule('events-advance', '10 * * * *', 'select private.advance_event_slots()');
select cron.schedule('events-notify', '20 * * * *', 'select private.notify_place_events()');
select cron.schedule(
  'events-purge',
  '47 3 * * *',
  $cmd$delete from public.events where ends_at < now() - interval '1 day'$cmd$
);

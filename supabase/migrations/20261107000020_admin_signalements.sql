-- =============================================================================
-- Findly — migration 20 : signalements, suspension de compte, réglages de l'appli
--                         et fonctions de l'administration
-- =============================================================================
-- - reports : un utilisateur signale un autre compte (motif + détails), depuis
--   l'appli (report_user). Personne ne lit les signalements, sauf l'administration.
-- - profiles.suspended_at : compte suspendu. require_uid refuse alors toute action
--   (code account_suspended) ; l'Edge Function admin bloque aussi la connexion (ban).
--   Suspension possible SEULEMENT avec au moins 2 signalements validés, venant de
--   2 personnes différentes.
-- - app_config : message d'information affiché dans l'appli, et interrupteurs pour
--   couper temporairement les photos ou les itinéraires (quota gratuit presque atteint).
-- - Fonctions admin_* : exécutables UNIQUEMENT par la clé de service (Edge Function
--   admin, après vérification du mot de passe administrateur). Jamais par l'appli.
--   Elles ne renvoient aucune position, aucune coordonnée de lieu.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Suspension
-- -----------------------------------------------------------------------------
alter table public.profiles
  add column suspended_at timestamptz,
  add column suspended_reason text constraint profiles_suspended_reason_length check (suspended_reason is null or char_length(suspended_reason) <= 300);
-- Aucune permission de modification pour l'appli (les droits de colonne existants ne les incluent pas).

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
  if exists (select 1 from public.profiles p where p.id = v_uid and p.suspended_at is not null) then
    raise exception using errcode = 'P0001', message = 'account_suspended',
      detail = 'Ton compte est suspendu suite à des signalements.';
  end if;
  return v_uid;
end;
$$;

-- Un compte suspendu ne peut pas non plus être cherché ni recevoir de demande.
create or replace function private.require_member_target(p_user_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles p where p.id = p_user_id and p.onboarded and p.suspended_at is null) then
    raise exception using errcode = 'P0001', message = 'target_unavailable',
      detail = 'Ce pote n''est pas disponible pour le moment.';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Signalements
-- -----------------------------------------------------------------------------
create type public.report_reason as enum ('harcelement', 'faux_profil', 'contenu_inapproprie', 'spam', 'danger', 'autre');

create table public.reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid references public.profiles (id) on delete set null,
  reported_id uuid not null references public.profiles (id) on delete cascade,
  place_id    uuid references public.places (id) on delete set null,
  reason      public.report_reason not null,
  details     text constraint reports_details_length check (details is null or char_length(details) <= 500),
  status      text not null default 'pending' constraint reports_status check (status in ('pending', 'valid', 'rejected')),
  created_at  timestamptz not null default now(),
  reviewed_at timestamptz,
  constraint reports_not_self check (reporter_id is distinct from reported_id)
);

create index reports_reported_idx on public.reports (reported_id, status);
create index reports_status_idx on public.reports (status, created_at desc);
-- Un seul signalement en attente par personne et par compte signalé.
create unique index reports_one_pending on public.reports (reporter_id, reported_id) where status = 'pending';

alter table public.reports enable row level security;
revoke all on public.reports from anon, authenticated;
-- Aucune politique : l'appli ne lit jamais les signalements.

-- Signaler un compte que je connais (ami, demande, recherche, lieu partagé). 10 par jour.
create or replace function public.report_user(p_user_id uuid, p_reason public.report_reason, p_details text default null, p_place_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_details text := nullif(trim(p_details), '');
begin
  if p_user_id = v_uid then
    raise exception using errcode = 'P0001', message = 'cannot_report_self', detail = 'Tu ne peux pas te signaler toi-même.';
  end if;
  if not exists (
    select 1 from public.friendships f
    where least(f.requester_id, f.addressee_id) = least(v_uid, p_user_id)
      and greatest(f.requester_id, f.addressee_id) = greatest(v_uid, p_user_id)
  ) and not exists (
    select 1 from public.search_sessions s
    where least(s.requester_id, s.target_id) = least(v_uid, p_user_id)
      and greatest(s.requester_id, s.target_id) = greatest(v_uid, p_user_id)
  ) and not exists (
    select 1 from public.place_shares sh join public.places p on p.id = sh.place_id
    where sh.shared_with = v_uid and p.user_id = p_user_id
  ) and not exists (
    select 1 from public.blocks b where b.blocker_id = v_uid and b.blocked_id = p_user_id
  ) then
    raise exception using errcode = 'P0001', message = 'target_unavailable', detail = 'Tu ne peux signaler que quelqu''un que tu connais sur Findly.';
  end if;
  if v_details is not null and char_length(v_details) > 500 then
    raise exception using errcode = 'P0001', message = 'invalid_report', detail = 'Les détails font 500 caractères maximum.';
  end if;
  perform private.consume_rate_limit('report', 10, interval '1 day');
  insert into public.reports (reporter_id, reported_id, place_id, reason, details)
  values (v_uid, p_user_id, p_place_id, p_reason, v_details)
  on conflict (reporter_id, reported_id) where status = 'pending'
  do update set reason = excluded.reason, details = excluded.details, place_id = coalesce(excluded.place_id, reports.place_id), created_at = now();
end;
$$;

revoke execute on function public.report_user(uuid, public.report_reason, text, uuid) from public, anon;
grant execute on function public.report_user(uuid, public.report_reason, text, uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Réglages de l'appli (une seule ligne)
-- -----------------------------------------------------------------------------
create table public.app_config (
  id              boolean primary key default true constraint app_config_single check (id),
  notice_message  text constraint app_config_notice_length check (notice_message is null or char_length(notice_message) <= 200),
  notice_level    text not null default 'info' constraint app_config_notice_level check (notice_level in ('info', 'warning')),
  photos_enabled  boolean not null default true,
  routes_enabled  boolean not null default true,
  updated_at      timestamptz not null default now()
);

insert into public.app_config (id) values (true);

alter table public.app_config enable row level security;
revoke all on public.app_config from anon, authenticated;
grant select on public.app_config to anon, authenticated;
create policy "app_config_read_all" on public.app_config for select to anon, authenticated using (true);

-- Les fonctions route et place-photo respectent les interrupteurs.
create or replace function public.place_photo_upload_access(p_place_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  if not (select c.photos_enabled from public.app_config c) then
    raise exception using errcode = 'P0001', message = 'feature_disabled', detail = 'Les photos sont momentanément désactivées.';
  end if;
  if not exists (select 1 from public.places p where p.id = p_place_id and p.user_id = v_uid) then
    raise exception using errcode = 'P0001', message = 'place_not_found', detail = 'Ce lieu n''existe pas ou ne t''appartient pas.';
  end if;
  perform private.consume_rate_limit('photo_upload', 30, interval '1 day');
  return v_uid;
end;
$$;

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
    where s.id = p_session_id and v_uid in (s.requester_id, s.target_id) and s.status = 'active' and s.expires_at > now()
  ) then
    raise exception using errcode = 'P0001', message = 'search_not_active', detail = 'Cette recherche n''est plus active.';
  end if;
  if p_consume then
    if not (select c.routes_enabled from public.app_config c) then
      raise exception using errcode = 'P0001', message = 'feature_disabled', detail = 'Les itinéraires sont momentanément désactivés.';
    end if;
    perform private.consume_rate_limit('route', 60, interval '1 hour');
  end if;
  return true;
end;
$$;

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
      and (p.user_id = v_uid or exists (select 1 from public.place_shares s where s.place_id = p.id and s.shared_with = v_uid))
  ) then
    raise exception using errcode = 'P0001', message = 'place_not_found', detail = 'Ce lieu n''existe pas ou ne t''est pas partagé.';
  end if;
  if p_consume then
    if not (select c.routes_enabled from public.app_config c) then
      raise exception using errcode = 'P0001', message = 'feature_disabled', detail = 'Les itinéraires sont momentanément désactivés.';
    end if;
    perform private.consume_rate_limit('route', 60, interval '1 hour');
  end if;
  return true;
end;
$$;

-- =============================================================================
-- 4. Administration (clé de service uniquement)
-- =============================================================================

-- Vue d'ensemble : tous les compteurs du tableau de bord.
create or replace function public.admin_overview()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'users_total', (select count(*) from auth.users),
    'users_members', (select count(*) from public.profiles p where p.onboarded),
    'users_anonymous', (select count(*) from auth.users u where u.is_anonymous),
    'users_suspended', (select count(*) from public.profiles p where p.suspended_at is not null),
    'active_1d', (select count(*) from auth.users u where u.last_sign_in_at > now() - interval '1 day'),
    'active_7d', (select count(*) from auth.users u where u.last_sign_in_at > now() - interval '7 days'),
    'active_30d', (select count(*) from auth.users u where u.last_sign_in_at > now() - interval '30 days'),
    'new_7d', (select count(*) from public.profiles p where p.onboarded and p.created_at > now() - interval '7 days'),
    'friendships', (select count(*) from public.friendships f where f.status = 'accepted'),
    'searches_open', (select count(*) from public.search_sessions s where s.status in ('pending', 'active')),
    'searches_30d', (select count(*) from public.search_sessions s),
    'found_total', (select coalesce(sum(s.found_total), 0) / 2 from public.user_stats s),
    'places', (select count(*) from public.places),
    'photos', (select count(*) from public.places p where p.photo_public_id is not null),
    'shares', (select count(*) from public.place_shares),
    'push_devices', (select count(*) from public.push_subscriptions),
    'guided_km', (select coalesce(sum(s.guided_meters), 0) / 1000 from public.user_stats s),
    'routes_today', (select count(*) from private.rate_limit_hits h where h.action = 'route' and h.created_at > date_trunc('day', now())),
    'routes_month', (select count(*) from private.rate_limit_hits h where h.action = 'route' and h.created_at > date_trunc('month', now())),
    'photo_uploads_month', (select count(*) from private.rate_limit_hits h where h.action = 'photo_upload' and h.created_at > date_trunc('month', now())),
    'reports_pending', (select count(*) from public.reports r where r.status = 'pending'),
    'db_bytes', pg_database_size(current_database())
  );
$$;

-- Courbes par jour (inscriptions, recherches, retrouvailles, lieux) sur p_days jours.
create or replace function public.admin_daily(p_days integer default 30)
returns table (day date, new_users bigint, searches bigint, founds bigint, places bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with days as (
    select generate_series(current_date - (least(greatest(p_days, 1), 90) - 1), current_date, interval '1 day')::date as day
  )
  select d.day,
    (select count(*) from public.profiles p where p.onboarded and p.created_at::date = d.day),
    (select count(*) from public.search_sessions s where s.created_at::date = d.day),
    (select count(*) from public.search_sessions s where s.found_at::date = d.day),
    (select count(*) from public.places p where p.created_at::date = d.day)
  from days d
  order by d.day;
$$;

-- Liste des comptes (recherche par prénom, pseudo ou email).
create or replace function public.admin_list_users(p_query text default null, p_limit integer default 50, p_offset integer default 0)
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
    where p_query is null or p_query = ''
       or p.display_name ilike '%' || p_query || '%'
       or p.username ilike '%' || p_query || '%'
       or u.email ilike '%' || p_query || '%'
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

-- Signalements (avec les noms, et la photo signalée s'il y en a une).
create or replace function public.admin_list_reports(p_status text default 'pending')
returns table (
  id uuid, reason public.report_reason, details text, status text, created_at timestamptz,
  reporter_id uuid, reporter_name text, reported_id uuid, reported_name text, reported_username text,
  reported_suspended_at timestamptz, valid_reporters bigint, place_id uuid, place_name text, photo_public_id text
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.reason, r.details, r.status, r.created_at,
    r.reporter_id, rp.display_name, r.reported_id, tp.display_name, tp.username, tp.suspended_at,
    (select count(distinct r2.reporter_id) from public.reports r2 where r2.reported_id = r.reported_id and r2.status = 'valid'),
    r.place_id, pl.name, pl.photo_public_id
  from public.reports r
  left join public.profiles rp on rp.id = r.reporter_id
  join public.profiles tp on tp.id = r.reported_id
  left join public.places pl on pl.id = r.place_id
  where p_status is null or r.status = p_status
  order by r.created_at desc
  limit 300;
$$;

create or replace function public.admin_review_report(p_report_id uuid, p_valid boolean)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.reports set status = case when p_valid then 'valid' else 'rejected' end, reviewed_at = now()
  where id = p_report_id;
$$;

-- Suspension : au moins 2 signalements validés venant de 2 personnes différentes.
create or replace function public.admin_suspend(p_user_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(distinct r.reporter_id) from public.reports r where r.reported_id = p_user_id and r.status = 'valid') < 2 then
    raise exception using errcode = 'P0001', message = 'not_enough_reports',
      detail = 'Il faut au moins 2 signalements validés, venant de 2 personnes différentes.';
  end if;
  update public.profiles set suspended_at = now(), suspended_reason = left(nullif(trim(p_reason), ''), 300) where id = p_user_id;
  -- Ses recherches en cours s'arrêtent.
  update public.search_sessions s
  set status = case when s.status = 'active' then 'ended'::public.search_status else 'cancelled'::public.search_status end,
      ended_at = now(), ended_by = p_user_id
  where s.status in ('pending', 'active') and p_user_id in (s.requester_id, s.target_id);
  -- Ses lieux ne sont plus partagés.
  delete from public.place_shares sh using public.places p where p.id = sh.place_id and p.user_id = p_user_id;
end;
$$;

create or replace function public.admin_unsuspend(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.profiles set suspended_at = null, suspended_reason = null where id = p_user_id;
$$;

-- Recherches ouvertes (pour débloquer une recherche coincée).
create or replace function public.admin_open_searches()
returns table (id uuid, status public.search_status, created_at timestamptz, expires_at timestamptz, requester_name text, target_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.status, s.created_at, s.expires_at, a.display_name, b.display_name
  from public.search_sessions s
  join public.profiles a on a.id = s.requester_id
  join public.profiles b on b.id = s.target_id
  where s.status in ('pending', 'active')
  order by s.created_at;
$$;

create or replace function public.admin_end_search(p_session_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.search_sessions
  set status = case when status = 'active' then 'ended'::public.search_status else 'cancelled'::public.search_status end,
      ended_at = now()
  where id = p_session_id and status in ('pending', 'active');
$$;

-- Remet à zéro les limites d'appels d'un compte (itinéraires, photos, demandes…).
create or replace function public.admin_reset_limits(p_user_id uuid)
returns integer
language sql
security definer
set search_path = ''
as $$
  with deleted as (delete from private.rate_limit_hits h where h.user_id = p_user_id returning 1)
  select count(*)::integer from deleted;
$$;

-- Retire la photo d'un lieu (la base la supprime aussi chez Cloudinary).
create or replace function public.admin_remove_photo(p_place_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.places set photo_public_id = null where id = p_place_id;
$$;

create or replace function public.admin_set_config(p_notice_message text, p_notice_level text, p_photos_enabled boolean, p_routes_enabled boolean)
returns public.app_config
language sql
security definer
set search_path = ''
as $$
  update public.app_config
  set notice_message = left(nullif(trim(p_notice_message), ''), 200),
      notice_level = case when p_notice_level = 'warning' then 'warning' else 'info' end,
      photos_enabled = p_photos_enabled,
      routes_enabled = p_routes_enabled,
      updated_at = now()
  where id
  returning *;
$$;

-- Droits : les fonctions admin_* ne sont exécutables que par la clé de service.
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.admin_overview()',
    'public.admin_daily(integer)',
    'public.admin_list_users(text, integer, integer)',
    'public.admin_list_reports(text)',
    'public.admin_review_report(uuid, boolean)',
    'public.admin_suspend(uuid, text)',
    'public.admin_unsuspend(uuid)',
    'public.admin_open_searches()',
    'public.admin_end_search(uuid)',
    'public.admin_reset_limits(uuid)',
    'public.admin_remove_photo(uuid)',
    'public.admin_set_config(text, text, boolean, boolean)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;

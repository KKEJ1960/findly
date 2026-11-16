-- =============================================================================
-- Sortir : chaque jour a sa part, les annonces payées passent devant dans leur journée
-- =============================================================================
-- Avant : les N événements les plus proches DANS LE TEMPS. Avec ~18 000 événements en
-- Île-de-France, tout partait sur les prochaines heures : la semaine disparaissait, et
-- une annonce payée pour demain pouvait ne jamais s'afficher.
-- Désormais : la liste est répartie sur toute la période (une part par jour, 3 au moins),
-- et dans chaque journée on garde d'abord les annonces sponsorisées, puis les plus proches.
-- Mêmes signatures et mêmes droits qu'avant.
-- =============================================================================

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
  source_updated_at timestamptz, status smallint, distance_m integer, sponsored boolean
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
  -- Part de chaque jour : la liste couvre toute la période, pas seulement les prochaines heures.
  v_days integer := greatest(1, ceil(extract(epoch from (least(coalesce(p_to, now() + interval '7 days'), coalesce(p_from, now()) + interval '31 days') - coalesce(p_from, now()))) / 86400.0)::integer);
  v_per_day integer;
begin
  v_per_day := greatest(3, ceil(v_limit::numeric / v_days)::integer);
  if auth.uid() is null then
    raise exception using errcode = 'P0001', message = 'not_authenticated', detail = 'Vous devez être connecté.';
  end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception using errcode = 'P0001', message = 'invalid_position', detail = 'Position invalide.';
  end if;
  v_dlat := v_radius / 111320.0;
  v_dlng := v_radius / (111320.0 * greatest(cos(radians(p_lat)), 0.2));

  return query
  select x.id, x.source, x.title, x.summary, x.category, x.starts_at, x.ends_at, x.lat, x.lng,
         x.venue, x.address, x.city, x.image_url, x.image_credits, x.link, x.is_free, x.price_text,
         x.licensor, x.licensor_url, x.source_updated_at, x.status, x.distance_m, x.sponsored
  from (
  select e.id, e.source, e.title, e.summary, e.category, e.starts_at, e.ends_at, e.lat, e.lng,
         e.venue, e.address, e.city, e.image_url, e.image_credits, e.link, e.is_free, e.price_text,
         e.licensor, e.licensor_url, e.source_updated_at, e.status, d.m as distance_m,
         coalesce(e.sponsored_until > now(), false) as sponsored,
         -- Dans chaque journée (heure de Paris) : les annonces payées d'abord, puis les plus proches.
         date_trunc('day', greatest(e.starts_at, v_from) at time zone 'Europe/Paris') as day,
         row_number() over (
           partition by date_trunc('day', greatest(e.starts_at, v_from) at time zone 'Europe/Paris')
           order by coalesce(e.sponsored_until > now(), false) desc, d.m, e.starts_at
         ) as rank_in_day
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
  ) x
  where x.rank_in_day <= v_per_day
  order by x.day, x.sponsored desc, x.starts_at, x.distance_m
  limit v_limit;
end;
$$;

create or replace function public.events_at_my_places(
  p_from timestamptz default now(),
  p_to timestamptz default now() + interval '14 days',
  p_radius_m integer default 250,
  p_limit integer default 40
)
returns table (
  id uuid, source text, title text, summary text, category text,
  starts_at timestamptz, ends_at timestamptz, lat double precision, lng double precision,
  venue text, address text, city text, image_url text, image_credits text, link text,
  is_free boolean, price_text text, licensor text, licensor_url text,
  source_updated_at timestamptz, status smallint,
  place_id uuid, place_name text, place_icon text, place_color text, distance_m integer, sponsored boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_radius double precision := least(greatest(coalesce(p_radius_m, 250), 50), 1000);
  v_limit integer := least(greatest(coalesce(p_limit, 40), 1), 100);
  v_from timestamptz := coalesce(p_from, now());
  v_to timestamptz := least(coalesce(p_to, now() + interval '14 days'), coalesce(p_from, now()) + interval '31 days');
  -- Les annonces sponsorisées portent plus loin (jusqu'à 4 km selon la formule).
  v_reach double precision := 4000;
  v_dlat double precision := 4000 / 111320.0;
  v_days integer := greatest(1, ceil(extract(epoch from (least(coalesce(p_to, now() + interval '14 days'), coalesce(p_from, now()) + interval '31 days') - coalesce(p_from, now()))) / 86400.0)::integer);
  v_per_day integer;
begin
  v_per_day := greatest(3, ceil(v_limit::numeric / v_days)::integer);
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'not_authenticated', detail = 'Vous devez être connecté.';
  end if;

  return query
  select x.id, x.source, x.title, x.summary, x.category, x.starts_at, x.ends_at, x.lat, x.lng,
         x.venue, x.address, x.city, x.image_url, x.image_credits, x.link, x.is_free, x.price_text,
         x.licensor, x.licensor_url, x.source_updated_at, x.status,
         x.place_id, x.place_name, x.place_icon, x.place_color, x.distance_m, x.sponsored
  from (
   select y.*,
          date_trunc('day', greatest(y.starts_at, v_from) at time zone 'Europe/Paris') as day,
          row_number() over (
            partition by date_trunc('day', greatest(y.starts_at, v_from) at time zone 'Europe/Paris')
            order by y.sponsored desc, y.distance_m, y.starts_at
          ) as rank_in_day
   from (
    select distinct on (e.id)
           e.id, e.source, e.title, e.summary, e.category, e.starts_at, e.ends_at, e.lat, e.lng,
           e.venue, e.address, e.city, e.image_url, e.image_credits, e.link, e.is_free, e.price_text,
           e.licensor, e.licensor_url, e.source_updated_at, e.status,
           p.id as place_id, p.name as place_name, p.icon as place_icon, p.color as place_color, d.m as distance_m,
           coalesce(e.sponsored_until > now(), false) as sponsored
    from public.places p
    join public.events e
      on e.lat between p.lat - v_dlat and p.lat + v_dlat
     and e.lng between p.lng - v_dlat / greatest(cos(radians(p.lat)), 0.2)
                   and p.lng + v_dlat / greatest(cos(radians(p.lat)), 0.2)
    cross join lateral (
      select round(2 * 6371000 * asin(sqrt(
        power(sin(radians(e.lat - p.lat) / 2), 2)
        + cos(radians(p.lat)) * cos(radians(e.lat)) * power(sin(radians(e.lng - p.lng) / 2), 2)
      )))::integer as m
    ) d
    where p.user_id = v_uid
      and e.ends_at > v_from
      and e.starts_at < v_to
      and e.status <> 6
      and d.m <= case when e.sponsored_until > now() then least(coalesce(e.promo_radius_m, v_radius), v_reach) else v_radius end
    order by e.id, d.m
   ) y
  ) x
  where x.rank_in_day <= v_per_day
  -- Une annonce sponsorisée passe devant, le même jour.
  order by x.day, x.sponsored desc, x.starts_at, x.distance_m
  limit v_limit;
end;
$$;

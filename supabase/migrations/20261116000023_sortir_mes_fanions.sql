-- =============================================================================
-- Findly — migration 23 : « Ça bouge à tes fanions »
-- =============================================================================
-- Les événements à côté de MES lieux enregistrés (le fanion le plus proche pour
-- chacun). Rien n'est enregistré ni révélé : la requête ne lit que mes propres lieux.
-- =============================================================================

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
  place_id uuid, place_name text, place_icon text, place_color text, distance_m integer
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
  v_dlat double precision := least(greatest(coalesce(p_radius_m, 250), 50), 1000) / 111320.0;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'not_authenticated', detail = 'Vous devez être connecté.';
  end if;

  return query
  select x.id, x.source, x.title, x.summary, x.category, x.starts_at, x.ends_at, x.lat, x.lng,
         x.venue, x.address, x.city, x.image_url, x.image_credits, x.link, x.is_free, x.price_text,
         x.licensor, x.licensor_url, x.source_updated_at, x.status,
         x.place_id, x.place_name, x.place_icon, x.place_color, x.distance_m
  from (
    select distinct on (e.id)
           e.id, e.source, e.title, e.summary, e.category, e.starts_at, e.ends_at, e.lat, e.lng,
           e.venue, e.address, e.city, e.image_url, e.image_credits, e.link, e.is_free, e.price_text,
           e.licensor, e.licensor_url, e.source_updated_at, e.status,
           p.id as place_id, p.name as place_name, p.icon as place_icon, p.color as place_color, d.m as distance_m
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
      and d.m <= v_radius
    order by e.id, d.m
  ) x
  order by x.starts_at, x.distance_m
  limit v_limit;
end;
$$;

revoke execute on function public.events_at_my_places(timestamptz, timestamptz, integer, integer) from public, anon;
grant execute on function public.events_at_my_places(timestamptz, timestamptz, integer, integer) to authenticated;

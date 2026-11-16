-- =============================================================================
-- Findly — migration 25 : Findly Pro (événements sponsorisés par les entreprises)
-- =============================================================================
-- 1. promo_plans      : les formules (Découverte 9 €, Pro 29 €/mois, Premium 79 €/mois),
--                       modifiables depuis l'admin.
-- 2. businesses       : un compte entreprise par utilisateur (email + mot de passe).
-- 3. business_events  : les événements créés dans le studio (brouillon → payé/en
--                       attente → validé par l'admin → publié dans Findly).
-- 4. payments         : l'argent reçu (écrit uniquement par le serveur, via Stripe).
-- 5. Publication      : un événement validé est copié dans public.events (source « pro »)
--                       avec « Sponsorisé » jusqu'à la fin de sa promotion.
-- 6. Statistiques     : vues, clics, « Y aller », invitations (une vue par personne et par jour).
-- 7. Signalements     : les utilisateurs peuvent signaler une annonce ; l'admin tranche.
-- 8. Admin            : fonctions réservées au serveur (service_role).
-- Rien ne révèle aux entreprises qui a vu quoi : seulement des totaux.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Formules
-- -----------------------------------------------------------------------------
create table public.promo_plans (
  id               text primary key constraint promo_plans_id check (id in ('decouverte', 'pro', 'premium')),
  label            text not null,
  price_cents      integer not null constraint promo_plans_price check (price_cents between 100 and 100000),
  -- 'once' : à l'événement ; 'month' : abonnement mensuel.
  billing          text not null constraint promo_plans_billing check (billing in ('once', 'month')),
  -- Événements promus par mois (null : illimité ; ignoré pour 'once').
  promos_per_month integer,
  -- Durée d'une promotion (jours) ; plafonnée à la fin de l'événement.
  duration_days    integer not null default 7,
  -- Rayon autour des fanions où l'annonce apparaît (m).
  radius_m         integer not null default 1000,
  -- Notification aux personnes qui ont un fanion à côté.
  notify           boolean not null default false,
  active           boolean not null default true,
  sort             integer not null default 0,
  updated_at       timestamptz not null default now()
);

insert into public.promo_plans (id, label, price_cents, billing, promos_per_month, duration_days, radius_m, notify, sort) values
  ('decouverte', 'Découverte', 900, 'once', null, 7, 1000, false, 1),
  ('pro', 'Pro', 2900, 'month', 5, 30, 2000, false, 2),
  ('premium', 'Premium', 7900, 'month', null, 30, 4000, true, 3);

alter table public.promo_plans enable row level security;
revoke all on public.promo_plans from anon, authenticated;
grant select on public.promo_plans to anon, authenticated;
grant all on public.promo_plans to service_role;
create policy "promo_plans_select_active" on public.promo_plans for select to anon, authenticated using (active);

-- -----------------------------------------------------------------------------
-- 2. Entreprises
-- -----------------------------------------------------------------------------
create table public.businesses (
  id                     uuid primary key default gen_random_uuid(),
  owner_id               uuid not null unique references public.profiles (id) on delete cascade,
  name                   text not null constraint businesses_name check (char_length(trim(name)) between 2 and 80),
  contact_email          text not null constraint businesses_email check (contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone                  text constraint businesses_phone check (phone is null or char_length(phone) <= 30),
  website                text constraint businesses_website check (website is null or website ~* '^https?://'),
  siret                  text constraint businesses_siret check (siret is null or siret ~ '^\d{14}$'),
  address                text not null default '',
  city                   text not null default '',
  lat                    double precision constraint businesses_lat check (lat is null or lat between -90 and 90),
  lng                    double precision constraint businesses_lng check (lng is null or lng between -180 and 180),
  logo_url               text constraint businesses_logo check (logo_url is null or logo_url like 'https://res.cloudinary.com/%'),
  status                 text not null default 'active' constraint businesses_status check (status in ('active', 'suspended')),
  suspended_reason       text,
  -- Abonnement (écrit par le serveur, via Stripe).
  plan_id                text references public.promo_plans (id),
  subscription_status    text constraint businesses_sub_status check (subscription_status is null or subscription_status in ('active', 'past_due', 'canceled', 'incomplete', 'trialing', 'unpaid')),
  current_period_start   timestamptz,
  current_period_end     timestamptz,
  stripe_customer_id     text unique,
  stripe_subscription_id text unique,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);

alter table public.businesses enable row level security;
revoke all on public.businesses from anon, authenticated;
grant select on public.businesses to authenticated;
grant update (name, contact_email, phone, website, siret, address, city, lat, lng, logo_url) on public.businesses to authenticated;
grant all on public.businesses to service_role;

create policy "businesses_select_own" on public.businesses for select to authenticated using (owner_id = (select auth.uid()));
create policy "businesses_update_own" on public.businesses for update to authenticated
  using (owner_id = (select auth.uid()) and status = 'active') with check (owner_id = (select auth.uid()));

/** Mon entreprise (active), sinon erreur. Comptes anonymes refusés. */
create or replace function private.require_business()
returns public.businesses
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_business public.businesses;
begin
  if v_uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception using errcode = 'P0001', message = 'not_authenticated', detail = 'Connecte-toi à ton compte entreprise.';
  end if;
  select * into v_business from public.businesses b where b.owner_id = v_uid;
  if not found then
    raise exception using errcode = 'P0001', message = 'business_required', detail = 'Crée d’abord la fiche de ton entreprise.';
  end if;
  if v_business.status <> 'active' then
    raise exception using errcode = 'P0001', message = 'business_suspended',
      detail = coalesce('Compte suspendu : ' || v_business.suspended_reason, 'Compte suspendu. Contacte Findly.');
  end if;
  return v_business;
end;
$$;
revoke execute on function private.require_business() from public, anon, authenticated;

/** Créer la fiche de mon entreprise (une seule par compte). */
create or replace function public.create_business(
  p_name text, p_contact_email text, p_phone text default null, p_website text default null, p_siret text default null,
  p_address text default '', p_city text default '', p_lat double precision default null, p_lng double precision default null
)
returns public.businesses
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_business public.businesses;
begin
  if v_uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
     or exists (select 1 from auth.users u where u.id = v_uid and u.is_anonymous) then
    raise exception using errcode = 'P0001', message = 'not_authenticated', detail = 'Crée d’abord ton compte avec un email et un mot de passe.';
  end if;
  if exists (select 1 from public.businesses b where b.owner_id = v_uid) then
    raise exception using errcode = 'P0001', message = 'business_exists', detail = 'Ce compte a déjà une entreprise.';
  end if;
  insert into public.businesses (owner_id, name, contact_email, phone, website, siret, address, city, lat, lng)
  values (v_uid, trim(p_name), lower(trim(p_contact_email)), nullif(trim(p_phone), ''), nullif(trim(p_website), ''),
          nullif(regexp_replace(coalesce(p_siret, ''), '\s', '', 'g'), ''), coalesce(p_address, ''), coalesce(p_city, ''), p_lat, p_lng)
  returning * into v_business;
  return v_business;
end;
$$;
revoke execute on function public.create_business(text, text, text, text, text, text, text, double precision, double precision) from public, anon;
grant execute on function public.create_business(text, text, text, text, text, text, text, double precision, double precision) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Événements des entreprises
-- -----------------------------------------------------------------------------
create table public.business_events (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references public.businesses (id) on delete cascade,
  title           text not null default '' constraint business_events_title check (char_length(title) <= 120),
  summary         text not null default '' constraint business_events_summary check (char_length(summary) <= 1000),
  category        text not null default 'other'
                  constraint business_events_category check (category in ('music', 'food', 'market', 'culture', 'sport', 'family', 'party', 'nature', 'other')),
  starts_at       timestamptz,
  ends_at         timestamptz,
  lat             double precision constraint business_events_lat check (lat is null or lat between -90 and 90),
  lng             double precision constraint business_events_lng check (lng is null or lng between -180 and 180),
  venue           text not null default '' constraint business_events_venue check (char_length(venue) <= 120),
  address         text not null default '' constraint business_events_address check (char_length(address) <= 200),
  city            text not null default '' constraint business_events_city check (char_length(city) <= 80),
  is_free         boolean,
  price_text      text constraint business_events_price check (price_text is null or char_length(price_text) <= 120),
  link            text constraint business_events_link check (link is null or link ~* '^https?://'),
  -- Affiche exportée du studio (Cloudinary, publique) et sa composition (pour la retoucher).
  poster_url      text constraint business_events_poster check (poster_url is null or poster_url like 'https://res.cloudinary.com/%'),
  poster_design   jsonb not null default '{}'::jsonb,
  -- draft : brouillon ; pending : payé, en attente de validation ; approved : en ligne ;
  -- rejected : refusé (motif) ; archived : terminé ou retiré.
  status          text not null default 'draft' constraint business_events_status check (status in ('draft', 'pending', 'approved', 'rejected', 'archived')),
  reject_reason   text,
  promotion_plan  text references public.promo_plans (id),
  submitted_at    timestamptz,
  reviewed_at     timestamptz,
  promoted_until  timestamptz,
  -- L'événement publié dans Findly (public.events).
  event_id        uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint business_events_dates check (ends_at is null or starts_at is null or ends_at > starts_at)
);

create index business_events_business_idx on public.business_events (business_id, created_at desc);
create index business_events_review_idx on public.business_events (status, submitted_at) where status = 'pending';

alter table public.business_events enable row level security;
revoke all on public.business_events from anon, authenticated;
grant select, delete on public.business_events to authenticated;
grant insert (business_id, title, summary, category, starts_at, ends_at, lat, lng, venue, address, city, is_free, price_text, link, poster_url, poster_design)
  on public.business_events to authenticated;
grant update (title, summary, category, starts_at, ends_at, lat, lng, venue, address, city, is_free, price_text, link, poster_url, poster_design)
  on public.business_events to authenticated;
grant all on public.business_events to service_role;

create or replace function private.owns_business(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.businesses b where b.id = p_business_id and b.owner_id = auth.uid() and b.status = 'active');
$$;
revoke execute on function private.owns_business(uuid) from public, anon;
grant execute on function private.owns_business(uuid) to authenticated;

create policy "business_events_select_own" on public.business_events for select to authenticated
  using (private.owns_business(business_id));
create policy "business_events_insert_own" on public.business_events for insert to authenticated
  with check (private.owns_business(business_id));
-- Modifiable seulement en brouillon ou après un refus (une annonce validée ne change pas en douce).
create policy "business_events_update_own" on public.business_events for update to authenticated
  using (private.owns_business(business_id) and status in ('draft', 'rejected'))
  with check (private.owns_business(business_id));
create policy "business_events_delete_own" on public.business_events for delete to authenticated
  using (private.owns_business(business_id) and status in ('draft', 'rejected', 'archived'));

-- Un refus corrigé redevient un brouillon.
create or replace function private.business_event_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and old.status = 'rejected' and new.status = 'rejected' and current_user <> 'service_role' then
    new.status := 'draft';
  end if;
  return new;
end;
$$;

create trigger business_events_touch before update on public.business_events
  for each row execute function private.business_event_touch();

/** Prêt à être promu : tout ce qu'il faut pour une annonce correcte. */
create or replace function private.check_business_event_ready(p_event public.business_events)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if char_length(trim(p_event.title)) < 3 then
    raise exception using errcode = 'P0001', message = 'event_incomplete', detail = 'Donne un titre à ton événement.';
  end if;
  if p_event.starts_at is null or p_event.ends_at is null then
    raise exception using errcode = 'P0001', message = 'event_incomplete', detail = 'Indique la date et l’heure.';
  end if;
  if p_event.ends_at <= now() then
    raise exception using errcode = 'P0001', message = 'event_incomplete', detail = 'Cet événement est déjà terminé.';
  end if;
  if p_event.lat is null or p_event.lng is null then
    raise exception using errcode = 'P0001', message = 'event_incomplete', detail = 'Place l’épingle du lieu sur la carte.';
  end if;
  if p_event.poster_url is null then
    raise exception using errcode = 'P0001', message = 'event_incomplete', detail = 'Termine l’affiche dans le studio.';
  end if;
end;
$$;
revoke execute on function private.check_business_event_ready(public.business_events) from public, anon, authenticated;

/** Vérifie qu'un événement peut être payé (appelée par le serveur de paiement, au nom de l'entreprise). */
create or replace function public.business_event_checkout_check(p_event_id uuid)
returns public.business_events
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_business public.businesses := private.require_business();
  v_event public.business_events;
begin
  select * into v_event from public.business_events e where e.id = p_event_id and e.business_id = v_business.id;
  if not found then
    raise exception using errcode = 'P0001', message = 'event_not_found', detail = 'Événement introuvable.';
  end if;
  if v_event.status not in ('draft', 'rejected') then
    raise exception using errcode = 'P0001', message = 'event_locked', detail = 'Cet événement est déjà envoyé ou en ligne.';
  end if;
  perform private.check_business_event_ready(v_event);
  return v_event;
end;
$$;
revoke execute on function public.business_event_checkout_check(uuid) from public, anon;
grant execute on function public.business_event_checkout_check(uuid) to authenticated;

/** Promotions déjà utilisées pendant la période d'abonnement en cours. */
create or replace function private.promos_used(p_business public.businesses)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::integer from public.business_events e
  where e.business_id = p_business.id
    and e.promotion_plan = p_business.plan_id
    and e.submitted_at >= coalesce(p_business.current_period_start, now() - interval '30 days')
    and e.status in ('pending', 'approved', 'archived');
$$;
revoke execute on function private.promos_used(public.businesses) from public, anon, authenticated;

/** Promouvoir avec mon abonnement (Pro / Premium) : sans nouveau paiement, dans la limite du mois. */
create or replace function public.promote_with_subscription(p_event_id uuid)
returns public.business_events
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business public.businesses := private.require_business();
  v_plan public.promo_plans;
  v_event public.business_events;
begin
  if v_business.plan_id is null or v_business.subscription_status not in ('active', 'trialing')
     or coalesce(v_business.current_period_end, now()) < now() then
    raise exception using errcode = 'P0001', message = 'subscription_required', detail = 'Choisis une formule pour promouvoir cet événement.';
  end if;
  select * into v_plan from public.promo_plans p where p.id = v_business.plan_id;
  if v_plan.promos_per_month is not null and private.promos_used(v_business) >= v_plan.promos_per_month then
    raise exception using errcode = 'P0001', message = 'quota_reached',
      detail = format('Tu as utilisé tes %s promotions ce mois-ci. Passe en Premium pour en avoir plus.', v_plan.promos_per_month);
  end if;
  v_event := public.business_event_checkout_check(p_event_id);
  update public.business_events e
     set status = 'pending', promotion_plan = v_plan.id, submitted_at = now(), reject_reason = null
   where e.id = v_event.id
  returning * into v_event;
  return v_event;
end;
$$;
revoke execute on function public.promote_with_subscription(uuid) from public, anon;
grant execute on function public.promote_with_subscription(uuid) to authenticated;

/** Après un paiement à l'événement (serveur, webhook Stripe) : en attente de validation. */
create or replace function public.mark_business_event_paid(p_event_id uuid, p_plan text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.business_events e
     set status = 'pending', promotion_plan = p_plan, submitted_at = now(), reject_reason = null
   where e.id = p_event_id and e.status in ('draft', 'rejected');
$$;
revoke execute on function public.mark_business_event_paid(uuid, text) from public, anon, authenticated;
grant execute on function public.mark_business_event_paid(uuid, text) to service_role;

-- -----------------------------------------------------------------------------
-- 4. Paiements (écrits par le serveur uniquement)
-- -----------------------------------------------------------------------------
create table public.payments (
  id                    uuid primary key default gen_random_uuid(),
  business_id           uuid references public.businesses (id) on delete set null,
  business_name         text not null default '',
  amount_cents          integer not null,
  currency              text not null default 'eur',
  kind                  text not null constraint payments_kind check (kind in ('once', 'subscription', 'refund')),
  plan_id               text,
  business_event_id     uuid references public.business_events (id) on delete set null,
  status                text not null default 'paid' constraint payments_status check (status in ('paid', 'refunded', 'failed')),
  stripe_session_id     text unique,
  stripe_invoice_id     text unique,
  stripe_payment_intent text,
  livemode              boolean not null default false,
  created_at            timestamptz not null default now()
);
create index payments_business_idx on public.payments (business_id, created_at desc);
create index payments_created_idx on public.payments (created_at desc);

alter table public.payments enable row level security;
revoke all on public.payments from anon, authenticated;
grant select on public.payments to authenticated;
grant all on public.payments to service_role;
create policy "payments_select_own" on public.payments for select to authenticated using (private.owns_business(business_id));

-- -----------------------------------------------------------------------------
-- 5. Publication dans Findly
-- -----------------------------------------------------------------------------
alter table public.events
  add column business_id uuid references public.businesses (id) on delete cascade,
  add column sponsored_until timestamptz,
  add column promo_radius_m integer,
  add column promo_notify boolean not null default false;

create index events_sponsored_idx on public.events (sponsored_until) where sponsored_until is not null;

/** Copie un événement validé dans public.events (« Sponsorisé » jusqu'à la fin de la promotion). */
create or replace function private.publish_business_event(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.business_events;
  v_business public.businesses;
  v_plan public.promo_plans;
  v_until timestamptz;
  v_published uuid;
begin
  select * into v_event from public.business_events e where e.id = p_id;
  select * into v_business from public.businesses b where b.id = v_event.business_id;
  select * into v_plan from public.promo_plans p where p.id = coalesce(v_event.promotion_plan, 'decouverte');
  v_until := least(v_event.ends_at, now() + make_interval(days => v_plan.duration_days));

  insert into public.events (
    source, source_id, title, summary, category, starts_at, ends_at, slots, lat, lng, venue, address, city,
    image_url, image_credits, link, is_free, price_text, licensor, licensor_url, source_updated_at, status,
    business_id, sponsored_until, promo_radius_m, promo_notify
  ) values (
    'pro', v_event.id::text, v_event.title, v_event.summary, v_event.category, v_event.starts_at, v_event.ends_at,
    jsonb_build_array(jsonb_build_array(v_event.starts_at, v_event.ends_at)),
    v_event.lat, v_event.lng, v_event.venue, v_event.address, v_event.city,
    v_event.poster_url, v_business.name, v_event.link, v_event.is_free, v_event.price_text,
    v_business.name, v_business.website, now(), 1,
    v_business.id, v_until, v_plan.radius_m, v_plan.notify
  )
  on conflict (source, source_id) do update set
    title = excluded.title, summary = excluded.summary, category = excluded.category,
    starts_at = excluded.starts_at, ends_at = excluded.ends_at, slots = excluded.slots,
    lat = excluded.lat, lng = excluded.lng, venue = excluded.venue, address = excluded.address, city = excluded.city,
    image_url = excluded.image_url, image_credits = excluded.image_credits, link = excluded.link,
    is_free = excluded.is_free, price_text = excluded.price_text, licensor = excluded.licensor,
    licensor_url = excluded.licensor_url, source_updated_at = now(), status = 1,
    business_id = excluded.business_id, sponsored_until = excluded.sponsored_until,
    promo_radius_m = excluded.promo_radius_m, promo_notify = excluded.promo_notify, updated_at = now()
  returning id into v_published;

  update public.business_events e
     set status = 'approved', reviewed_at = now(), promoted_until = v_until, event_id = v_published, reject_reason = null
   where e.id = p_id;
  return v_published;
end;
$$;
revoke execute on function private.publish_business_event(uuid) from public, anon, authenticated;

/** Retirer de Findly (annonce refusée après coup, entreprise suspendue…). */
create or replace function private.unpublish_business_event(p_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.events e where e.source = 'pro' and e.source_id = p_id::text;
$$;
revoke execute on function private.unpublish_business_event(uuid) from public, anon, authenticated;

-- Fin de promotion : l'événement reste visible comme les autres, sans « Sponsorisé » ;
-- l'annonce est archivée quand l'événement est terminé.
create or replace function private.close_finished_promotions()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.business_events e set status = 'archived'
   where e.status = 'approved' and e.ends_at < now();
$$;
revoke execute on function private.close_finished_promotions() from public, anon, authenticated;
select cron.schedule('pro-close-promotions', '33 * * * *', 'select private.close_finished_promotions()');

-- Recherches de Findly : « Sponsorisé » et rayon élargi pour les annonces promues.
drop function public.events_near(double precision, double precision, integer, timestamptz, timestamptz, text, integer);
create function public.events_near(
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
         e.licensor, e.licensor_url, e.source_updated_at, e.status, d.m as distance_m,
         coalesce(e.sponsored_until > now(), false) as sponsored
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

drop function public.events_at_my_places(timestamptz, timestamptz, integer, integer);
create function public.events_at_my_places(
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
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'not_authenticated', detail = 'Vous devez être connecté.';
  end if;

  return query
  select x.id, x.source, x.title, x.summary, x.category, x.starts_at, x.ends_at, x.lat, x.lng,
         x.venue, x.address, x.city, x.image_url, x.image_credits, x.link, x.is_free, x.price_text,
         x.licensor, x.licensor_url, x.source_updated_at, x.status,
         x.place_id, x.place_name, x.place_icon, x.place_color, x.distance_m, x.sponsored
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
  ) x
  -- Une annonce sponsorisée passe devant, le même jour.
  order by date_trunc('day', x.starts_at), x.sponsored desc, x.starts_at, x.distance_m
  limit v_limit;
end;
$$;
revoke execute on function public.events_at_my_places(timestamptz, timestamptz, integer, integer) from public, anon;
grant execute on function public.events_at_my_places(timestamptz, timestamptz, integer, integer) to authenticated;

-- -----------------------------------------------------------------------------
-- 6. Statistiques des annonces (totaux seulement)
-- -----------------------------------------------------------------------------
create table public.sponsored_stats (
  event_id    uuid not null references public.events (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  day         date not null,
  views       integer not null default 0,
  clicks      integer not null default 0,
  goes        integer not null default 0,
  invites     integer not null default 0,
  primary key (event_id, day)
);
create index sponsored_stats_business_idx on public.sponsored_stats (business_id, day desc);

alter table public.sponsored_stats enable row level security;
revoke all on public.sponsored_stats from anon, authenticated;
grant select on public.sponsored_stats to authenticated;
grant all on public.sponsored_stats to service_role;
create policy "sponsored_stats_select_own" on public.sponsored_stats for select to authenticated using (private.owns_business(business_id));

-- Une action par personne, par annonce et par jour (pas de gonflage).
create table private.sponsored_actions (
  event_id uuid not null,
  user_id  uuid not null,
  day      date not null,
  kind     text not null,
  primary key (event_id, user_id, day, kind)
);

/** Findly note une vue, un clic, un « Y aller » ou une invitation sur une annonce sponsorisée. */
create or replace function public.track_sponsored(p_event_id uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_business uuid;
  v_day date := (now() at time zone 'Europe/Paris')::date;
  v_rows integer;
begin
  if v_uid is null or p_kind not in ('view', 'click', 'go', 'invite') then
    return;
  end if;
  select e.business_id into v_business from public.events e where e.id = p_event_id and e.business_id is not null;
  if v_business is null then
    return;
  end if;
  insert into private.sponsored_actions (event_id, user_id, day, kind) values (p_event_id, v_uid, v_day, p_kind)
  on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return;
  end if;
  insert into public.sponsored_stats (event_id, business_id, day, views, clicks, goes, invites)
  values (p_event_id, v_business, v_day,
          (p_kind = 'view')::int, (p_kind = 'click')::int, (p_kind = 'go')::int, (p_kind = 'invite')::int)
  on conflict (event_id, day) do update set
    views = public.sponsored_stats.views + excluded.views,
    clicks = public.sponsored_stats.clicks + excluded.clicks,
    goes = public.sponsored_stats.goes + excluded.goes,
    invites = public.sponsored_stats.invites + excluded.invites;
end;
$$;
revoke execute on function public.track_sponsored(uuid, text) from public, anon;
grant execute on function public.track_sponsored(uuid, text) to authenticated;

select cron.schedule('pro-purge-actions', '51 4 * * *', $cmd$delete from private.sponsored_actions where day < current_date - 2$cmd$);

-- -----------------------------------------------------------------------------
-- 7. Signalements d'annonces
-- -----------------------------------------------------------------------------
create table public.event_reports (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reason      text not null constraint event_reports_reason check (reason in ('fake', 'misleading', 'offensive', 'cancelled', 'other')),
  details     text constraint event_reports_details check (details is null or char_length(details) <= 500),
  status      text not null default 'pending' constraint event_reports_status check (status in ('pending', 'dismissed', 'actioned')),
  created_at  timestamptz not null default now(),
  constraint event_reports_once unique (event_id, reporter_id)
);
alter table public.event_reports enable row level security;
revoke all on public.event_reports from anon, authenticated;
grant all on public.event_reports to service_role;

create or replace function public.report_event(p_event_id uuid, p_reason text, p_details text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'not_authenticated', detail = 'Vous devez être connecté.';
  end if;
  if not exists (select 1 from public.events e where e.id = p_event_id) then
    raise exception using errcode = 'P0001', message = 'event_not_found', detail = 'Événement introuvable.';
  end if;
  insert into public.event_reports (event_id, reporter_id, reason, details)
  values (p_event_id, v_uid, p_reason, nullif(trim(coalesce(p_details, '')), ''))
  on conflict (event_id, reporter_id) do nothing;
end;
$$;
revoke execute on function public.report_event(uuid, text, text) from public, anon;
grant execute on function public.report_event(uuid, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 8. Notification Premium : une annonce sponsorisée par jour au plus, jamais la nuit
-- -----------------------------------------------------------------------------
create table private.sponsored_notifications (
  user_id  uuid not null references public.profiles (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  sent_at  timestamptz not null default now(),
  primary key (user_id, event_id)
);
create index sponsored_notifications_recent_idx on private.sponsored_notifications (user_id, sent_at desc);

create or replace function private.notify_sponsored_events()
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
  if v_hour < 10 or v_hour >= 20 then
    return 0;
  end if;
  for v_row in
    select distinct on (p.user_id) p.user_id, e.id as event_id, p.id as place_id, p.name as place_name, e.title, e.starts_at
    from public.events e
    join public.places p
      on p.notify_events
     and p.lat between e.lat - e.promo_radius_m / 111320.0 and e.lat + e.promo_radius_m / 111320.0
     and p.lng between e.lng - e.promo_radius_m / (111320.0 * greatest(cos(radians(e.lat)), 0.2))
                   and e.lng + e.promo_radius_m / (111320.0 * greatest(cos(radians(e.lat)), 0.2))
    join public.user_settings s on s.user_id = p.user_id and s.notify_events
    where e.promo_notify
      and e.sponsored_until > now()
      and e.status <> 6
      and e.starts_at between now() + interval '2 hours' and now() + interval '3 days'
      and not exists (select 1 from private.sponsored_notifications n where n.user_id = p.user_id and n.event_id = e.id)
      and not exists (select 1 from private.sponsored_notifications n where n.user_id = p.user_id and n.sent_at > now() - interval '24 hours')
    order by p.user_id, e.starts_at
  loop
    insert into private.sponsored_notifications (user_id, event_id) values (v_row.user_id, v_row.event_id) on conflict do nothing;
    perform private.post_push('INSERT', 'event_matches', jsonb_build_object(
      'user_id', v_row.user_id, 'event_id', v_row.event_id, 'place_id', v_row.place_id,
      'place_name', v_row.place_name, 'title', v_row.title, 'starts_at', v_row.starts_at, 'sponsored', true
    ), null);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke execute on function private.notify_sponsored_events() from public, anon, authenticated;
select cron.schedule('pro-notify-sponsored', '40 * * * *', 'select private.notify_sponsored_events()');

-- -----------------------------------------------------------------------------
-- 9. Administration (serveur uniquement)
-- -----------------------------------------------------------------------------
/** File de modération : annonces payées en attente, et signalements. */
create or replace function public.admin_pro_queue()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'pending', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'title', e.title, 'summary', e.summary, 'category', e.category,
        'starts_at', e.starts_at, 'ends_at', e.ends_at, 'venue', e.venue, 'address', e.address, 'city', e.city,
        'lat', e.lat, 'lng', e.lng, 'price_text', e.price_text, 'is_free', e.is_free, 'link', e.link,
        'poster_url', e.poster_url, 'plan', e.promotion_plan, 'submitted_at', e.submitted_at,
        'business', jsonb_build_object('id', b.id, 'name', b.name, 'email', b.contact_email, 'siret', b.siret, 'website', b.website)
      ) order by e.submitted_at)
      from public.business_events e join public.businesses b on b.id = e.business_id
      where e.status = 'pending'
    ), '[]'::jsonb),
    'reports', coalesce((
      select jsonb_agg(jsonb_build_object(
        'event_id', r.event_id, 'title', ev.title, 'business', ev.licensor, 'source', ev.source,
        'count', r.n, 'reasons', r.reasons, 'last', r.last
      ) order by r.n desc)
      from (
        select event_id, count(*) as n, array_agg(distinct reason) as reasons, max(created_at) as last
        from public.event_reports where status = 'pending' group by event_id
      ) r join public.events ev on ev.id = r.event_id
    ), '[]'::jsonb)
  );
$$;
revoke execute on function public.admin_pro_queue() from public, anon, authenticated;
grant execute on function public.admin_pro_queue() to service_role;

/** Valider (publier) ou refuser (avec un motif) une annonce. */
create or replace function public.admin_review_business_event(p_id uuid, p_approve boolean, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.business_events;
begin
  select * into v_event from public.business_events e where e.id = p_id for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'event_not_found';
  end if;
  if p_approve then
    return jsonb_build_object('published', private.publish_business_event(p_id), 'refund', null);
  end if;
  perform private.unpublish_business_event(p_id);
  update public.business_events e
     set status = 'rejected', reviewed_at = now(), reject_reason = coalesce(nullif(trim(p_reason), ''), 'Annonce non conforme.'),
         promoted_until = null, event_id = null
   where e.id = p_id;
  -- Payé à l'événement : le serveur rembourse (le paiement à rembourser est renvoyé).
  return jsonb_build_object('published', null, 'refund', (
    select jsonb_build_object('payment_id', p.id, 'payment_intent', p.stripe_payment_intent)
    from public.payments p
    where p.business_event_id = p_id and p.kind = 'once' and p.status = 'paid'
    order by p.created_at desc limit 1
  ));
end;
$$;
revoke execute on function public.admin_review_business_event(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.admin_review_business_event(uuid, boolean, text) to service_role;

/** Retirer une annonce signalée (ou classer les signalements). */
create or replace function public.admin_resolve_event_reports(p_event_id uuid, p_remove boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source text;
  v_source_id text;
begin
  select e.source, e.source_id into v_source, v_source_id from public.events e where e.id = p_event_id;
  update public.event_reports r set status = case when p_remove then 'actioned' else 'dismissed' end
   where r.event_id = p_event_id and r.status = 'pending';
  if p_remove then
    if v_source = 'pro' then
      update public.business_events e set status = 'rejected', reject_reason = 'Retirée après signalements.', event_id = null
       where e.id = v_source_id::uuid;
    end if;
    -- Les événements publics retirés le restent (la synchronisation ne les remet pas : statut annulé).
    update public.events e set status = 6, sponsored_until = null where e.id = p_event_id;
  end if;
end;
$$;
revoke execute on function public.admin_resolve_event_reports(uuid, boolean) from public, anon, authenticated;
grant execute on function public.admin_resolve_event_reports(uuid, boolean) to service_role;

/** Entreprises, avec leur formule et ce qu'elles ont payé. */
create or replace function public.admin_list_businesses()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', b.id, 'name', b.name, 'email', b.contact_email, 'city', b.city, 'siret', b.siret, 'website', b.website,
    'status', b.status, 'suspended_reason', b.suspended_reason,
    'plan', b.plan_id, 'subscription_status', b.subscription_status, 'period_end', b.current_period_end,
    'created_at', b.created_at,
    'events', (select count(*) from public.business_events e where e.business_id = b.id and e.status <> 'draft'),
    'live', (select count(*) from public.business_events e where e.business_id = b.id and e.status = 'approved'),
    'paid_cents', (select coalesce(sum(case when p.kind = 'refund' then -p.amount_cents else p.amount_cents end), 0)
                   from public.payments p where p.business_id = b.id and p.status = 'paid')
  ) order by b.created_at desc), '[]'::jsonb)
  from public.businesses b;
$$;
revoke execute on function public.admin_list_businesses() from public, anon, authenticated;
grant execute on function public.admin_list_businesses() to service_role;

/** Suspendre / réactiver une entreprise (ses annonces disparaissent de Findly). */
create or replace function public.admin_set_business_status(p_id uuid, p_suspend boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.businesses b
     set status = case when p_suspend then 'suspended' else 'active' end,
         suspended_reason = case when p_suspend then nullif(trim(coalesce(p_reason, '')), '') else null end,
         updated_at = now()
   where b.id = p_id;
  if p_suspend then
    delete from public.events e where e.business_id = p_id;
    update public.business_events e set status = 'archived', event_id = null where e.business_id = p_id and e.status in ('approved', 'pending');
  end if;
end;
$$;
revoke execute on function public.admin_set_business_status(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.admin_set_business_status(uuid, boolean, text) to service_role;

/** L'argent : encaissé par mois, ce mois-ci, abonnés actifs, revenu mensuel récurrent, derniers paiements. */
create or replace function public.admin_revenue()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'total_cents', (select coalesce(sum(case when kind = 'refund' then -amount_cents else amount_cents end), 0) from public.payments where status = 'paid'),
    'month_cents', (select coalesce(sum(case when kind = 'refund' then -amount_cents else amount_cents end), 0) from public.payments
                    where status = 'paid' and created_at >= date_trunc('month', now())),
    'mrr_cents', (select coalesce(sum(pl.price_cents), 0) from public.businesses b join public.promo_plans pl on pl.id = b.plan_id
                  where b.subscription_status in ('active', 'trialing') and pl.billing = 'month'),
    'subscribers', (select jsonb_object_agg(plan_id, n) from (
                      select plan_id, count(*) as n from public.businesses
                      where subscription_status in ('active', 'trialing') and plan_id is not null group by plan_id) s),
    'businesses', (select count(*) from public.businesses),
    'live_events', (select count(*) from public.events where sponsored_until > now()),
    'by_month', coalesce((
      select jsonb_agg(jsonb_build_object('month', m, 'cents', c) order by m)
      from (
        select to_char(date_trunc('month', created_at), 'YYYY-MM') as m,
               sum(case when kind = 'refund' then -amount_cents else amount_cents end) as c
        from public.payments where status = 'paid' and created_at >= date_trunc('month', now()) - interval '11 months'
        group by 1
      ) x
    ), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'business', p.business_name, 'amount_cents', p.amount_cents, 'kind', p.kind, 'plan', p.plan_id,
        'status', p.status, 'livemode', p.livemode, 'created_at', p.created_at
      ) order by p.created_at desc)
      from (select * from public.payments order by created_at desc limit 30) p
    ), '[]'::jsonb),
    'plans', (select jsonb_agg(to_jsonb(pl) order by pl.sort) from public.promo_plans pl)
  );
$$;
revoke execute on function public.admin_revenue() from public, anon, authenticated;
grant execute on function public.admin_revenue() to service_role;

/** Changer le prix ou le contenu d'une formule (s'applique aux nouveaux paiements). */
create or replace function public.admin_update_plan(p_id text, p_price_cents integer, p_promos_per_month integer, p_duration_days integer, p_radius_m integer, p_notify boolean, p_active boolean)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.promo_plans set
    price_cents = p_price_cents, promos_per_month = p_promos_per_month, duration_days = p_duration_days,
    radius_m = p_radius_m, notify = p_notify, active = p_active, updated_at = now()
  where id = p_id;
$$;
revoke execute on function public.admin_update_plan(text, integer, integer, integer, integer, boolean, boolean) from public, anon, authenticated;
grant execute on function public.admin_update_plan(text, integer, integer, integer, integer, boolean, boolean) to service_role;

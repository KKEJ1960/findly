-- =============================================================================
-- Findly Pro — SIRET vérifié automatiquement (API publique « Recherche d'entreprises »)
-- =============================================================================
-- Le serveur (fonctions pro et admin) interroge l'API de l'État et range ici son verdict :
-- verified / name_mismatch / closed / not_found / unavailable, nom et adresse officiels,
-- distance avec l'adresse déclarée. L'entreprise peut le lire, jamais l'écrire.
-- Le verdict s'efface quand le SIRET, le nom ou l'adresse changent (il sera refait).
-- =============================================================================

alter table public.businesses add column siret_check jsonb;
-- Pas de droit d'écriture pour les entreprises (les droits de mise à jour sont donnés colonne par colonne).

create or replace function private.business_siret_stale()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.siret is distinct from old.siret or new.name is distinct from old.name
     or new.lat is distinct from old.lat or new.lng is distinct from old.lng then
    new.siret_check := null;
  end if;
  return new;
end;
$$;

create trigger businesses_siret_stale
  before update of siret, name, lat, lng on public.businesses
  for each row execute function private.business_siret_stale();

-- Le verdict dans la file de validation et la liste des entreprises de l'admin.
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
        'business', jsonb_build_object('id', b.id, 'name', b.name, 'email', b.contact_email, 'siret', b.siret, 'website', b.website, 'siret_check', b.siret_check)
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

create or replace function public.admin_list_businesses()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', b.id, 'name', b.name, 'email', b.contact_email, 'city', b.city, 'siret', b.siret, 'website', b.website, 'siret_check', b.siret_check,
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

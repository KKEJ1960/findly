-- =============================================================================
-- Findly — Ce que je n'ai pas encore vu (chiffres sur l'icône, les onglets, les éléments)
-- =============================================================================
-- Chaque notification préparée par send-push est aussi rangée ici, même si les push
-- sont coupés sur ce téléphone : l'appli sait toujours où il y a du nouveau.
-- Une notification de même « tag » remplace la précédente (une recherche, une invitation…).
-- Elle devient vue quand j'ouvre sa page (mark_notifications_seen), et n'est plus comptée
-- après 7 jours. Purge après 30 jours.
-- Écrite par le serveur (service_role) uniquement ; chacun ne lit que les siennes.
-- =============================================================================

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  tag        text not null constraint notifications_tag check (char_length(tag) <= 200),
  -- « event_invite », « event_match », « place_share », « friendship », « search »…
  kind       text not null constraint notifications_kind check (char_length(kind) <= 40),
  -- Page de l'appli à ouvrir (chemin interne, jamais un autre site).
  target     text not null constraint notifications_target check (target like '/%' and char_length(target) <= 300),
  title      text constraint notifications_title check (title is null or char_length(title) <= 200),
  body       text constraint notifications_body check (body is null or char_length(body) <= 500),
  created_at timestamptz not null default now(),
  seen_at    timestamptz,
  constraint notifications_once unique (user_id, tag)
);

create index notifications_unseen_idx on public.notifications (user_id, created_at desc) where seen_at is null;

alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant all on public.notifications to service_role;

create policy notifications_select_own on public.notifications
  for select to authenticated using (user_id = (select auth.uid()));

-- L'appli suit les nouveautés en direct (chiffres mis à jour sans recharger).
alter publication supabase_realtime add table public.notifications;

/**
 * J'ai ouvert une page : ses notifications sont vues.
 * p_target : chemin ouvert (« /sortir/<id> ») ; les cibles avec paramètres (« ?invitation=… ») comptent aussi.
 * null : tout marquer comme vu.
 */
create or replace function public.mark_notifications_seen(p_target text default null)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_count integer;
begin
  update public.notifications n
     set seen_at = now()
   where n.user_id = v_uid
     and n.seen_at is null
     and (p_target is null or n.target = p_target or n.target like p_target || '?%');
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function public.mark_notifications_seen(text) from public, anon;
grant execute on function public.mark_notifications_seen(text) to authenticated;

select cron.schedule('notifications-purge', '33 4 * * *', $cmd$delete from public.notifications where created_at < now() - interval '30 days'$cmd$);

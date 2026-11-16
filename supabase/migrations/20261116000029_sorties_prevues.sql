-- =============================================================================
-- Findly — Mes sorties prévues (« J'y vais » sur une sortie)
-- =============================================================================
-- Une sortie que je compte faire s'affiche dans l'onglet Lieux, à part de mes fanions,
-- et n'est pas permanente : l'appli ne montre que celles qui ne sont pas terminées, et
-- la ligne disparaît avec l'événement (purge quotidienne des événements terminés).
-- Chacun ne voit et ne gère que les siennes.
-- =============================================================================

create table public.event_plans (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  event_id   uuid not null references public.events (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, event_id)
);

create index event_plans_event_idx on public.event_plans (event_id);

alter table public.event_plans enable row level security;
revoke all on public.event_plans from anon, authenticated;
grant select, delete on public.event_plans to authenticated;
grant insert (user_id, event_id) on public.event_plans to authenticated;
grant all on public.event_plans to service_role;

create policy event_plans_select_own on public.event_plans
  for select to authenticated using (user_id = (select auth.uid()));

create policy event_plans_insert_own on public.event_plans
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    -- Seulement une sortie encore à venir ou en cours.
    and exists (select 1 from public.events e where e.id = event_id and e.ends_at > now() and e.status <> 6)
  );

create policy event_plans_delete_own on public.event_plans
  for delete to authenticated using (user_id = (select auth.uid()));

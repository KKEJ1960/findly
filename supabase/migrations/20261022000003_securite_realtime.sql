-- =============================================================================
-- Retrouve-moi — Prompt 3 : sécurité des canaux temps réel
-- =============================================================================
-- Les positions GPS ne sont JAMAIS stockées en base : elles transitent par un
-- canal Realtime « Broadcast » privé nommé `session:<id de la recherche>`.
--
-- Seuls les deux participants d'une recherche ACTIVE et non expirée peuvent
-- rejoindre ce canal, y écouter et y émettre (broadcast + presence).
--
-- Côté client :
--   const channel = supabase.channel(`session:${sessionId}`, {
--     config: { private: true },
--   });
--   channel
--     .on('broadcast', { event: 'position' }, ({ payload }) => { ... })
--     .on('broadcast', { event: 'status_changed' }, ({ payload }) => { ... })
--     .subscribe();
--   channel.send({ type: 'broadcast', event: 'position', payload: { lat, lng, accuracy } });
--
-- ⚠️ Dans le dashboard : Realtime → Settings → désactiver « Allow public access »
--    pour que les canaux non privés soient refusés.
-- =============================================================================

create or replace function private.can_access_session_channel(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_session_id uuid;
begin
  if p_topic is null
     or p_topic !~* '^session:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;

  v_session_id := substr(p_topic, length('session:') + 1)::uuid;

  return exists (
    select 1
    from public.search_sessions s
    where s.id = v_session_id
      and s.status = 'active'
      and s.expires_at > now()
      and (select auth.uid()) in (s.requester_id, s.target_id)
  );
end;
$$;

revoke execute on function private.can_access_session_channel(text) from public, anon;
grant execute on function private.can_access_session_channel(text) to authenticated;

-- -----------------------------------------------------------------------------
-- Politiques RLS sur realtime.messages (autorisation des canaux privés)
-- -----------------------------------------------------------------------------
drop policy if exists "session_participants_can_receive" on realtime.messages;
drop policy if exists "session_participants_can_send" on realtime.messages;

-- Recevoir (et rejoindre) le canal.
create policy "session_participants_can_receive"
  on realtime.messages for select
  to authenticated
  using (
    realtime.messages.extension in ('broadcast', 'presence')
    and private.can_access_session_channel((select realtime.topic()))
  );

-- Émettre sa position / sa présence sur le canal.
create policy "session_participants_can_send"
  on realtime.messages for insert
  to authenticated
  with check (
    realtime.messages.extension in ('broadcast', 'presence')
    and private.can_access_session_channel((select realtime.topic()))
  );

-- -----------------------------------------------------------------------------
-- Prévenir les deux participants dès qu'une session change de statut
-- (terminée, expirée...) pour que l'app coupe le partage de position.
-- -----------------------------------------------------------------------------
create or replace function private.broadcast_search_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    perform realtime.send(
      jsonb_build_object(
        'id', new.id,
        'status', new.status,
        'ended_by', new.ended_by,
        'expires_at', new.expires_at
      ),
      'status_changed',
      'session:' || new.id::text,
      true
    );
  end if;
  return new;
end;
$$;

revoke execute on function private.broadcast_search_status() from public, anon, authenticated;

create trigger search_sessions_broadcast_status
  after update of status on public.search_sessions
  for each row execute function private.broadcast_search_status();

-- -----------------------------------------------------------------------------
-- Postgres Changes : l'app peut s'abonner aux changements de ses recherches et
-- de ses demandes d'amis (la RLS de ces tables est appliquée par Realtime).
--   supabase.channel('mes-recherches')
--     .on('postgres_changes', { event: '*', schema: 'public', table: 'search_sessions' }, ...)
-- -----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'search_sessions'
  ) then
    alter publication supabase_realtime add table public.search_sessions;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'friendships'
  ) then
    alter publication supabase_realtime add table public.friendships;
  end if;
end;
$$;

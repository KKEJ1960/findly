-- =============================================================================
-- Findly — migration 13 : prolongation des recherches, rappel avant la fin,
--                          notification de test
-- =============================================================================
-- 1. search_sessions : minutes de prolongation, demande en attente, rappel envoyé.
--    Le plafond de sécurité devient : 60 min après l'acceptation + les prolongations
--    (chacune 60 min au plus, toujours avec l'accord de l'autre ou son autorisation).
-- 2. extend_session : si l'autre m'autorise à le chercher sans demander, prolongation
--    directe ; sinon, demande à l'autre (notification « … veut prolonger »).
-- 3. respond_extension : accepter / refuser une demande de prolongation.
-- 4. Rappel 5 min avant la fin (pg_cron, chaque minute) → notification aux deux.
-- 5. Notifications de ces événements (trigger dédié, même Edge Function send-push).
-- 6. send_test_notification : « M'envoyer une notification de test » (5 par heure).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Colonnes et plafond
-- -----------------------------------------------------------------------------
alter table public.search_sessions
  add column extended_minutes integer not null default 0 check (extended_minutes >= 0),
  add column extended_by uuid references public.profiles (id) on delete set null,
  add column extension_requested_by uuid references public.profiles (id) on delete set null,
  add column extension_requested_at timestamptz,
  add column reminder_sent_at timestamptz;

alter table public.search_sessions drop constraint if exists search_sessions_max_duration;
alter table public.search_sessions
  add constraint search_sessions_max_duration
  check (expires_at <= coalesce(accepted_at, created_at) + make_interval(mins => 60 + extended_minutes)) not valid;

-- Durée d'une prolongation : la durée de partage choisie par la personne cherchée, 60 min au plus.
create or replace function private.extension_minutes(p_target_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select least(coalesce((select s.session_minutes from public.user_settings s where s.user_id = p_target_id), 15), 60);
$$;

revoke execute on function private.extension_minutes(uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. extend_session
-- -----------------------------------------------------------------------------
create or replace function public.extend_session(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_row public.search_sessions;
  v_other uuid;
  v_minutes integer;
begin
  select * into v_row
  from public.search_sessions s
  where s.id = p_session_id and v_uid in (s.requester_id, s.target_id)
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'search_not_found', detail = 'Recherche introuvable.';
  end if;
  if v_row.status <> 'active' or v_row.expires_at <= now() then
    raise exception using errcode = 'P0001', message = 'search_not_active',
      detail = 'Cette recherche n''est plus active.';
  end if;
  if v_row.expires_at > now() + interval '10 minutes' then
    raise exception using errcode = 'P0001', message = 'extension_too_early',
      detail = 'Tu pourras prolonger pendant les 10 dernières minutes.';
  end if;

  v_other := case when v_row.requester_id = v_uid then v_row.target_id else v_row.requester_id end;
  v_minutes := private.extension_minutes(v_row.target_id);

  -- Prolongation directe : l'autre m'autorise à le chercher sans demander,
  -- ou il avait lui-même demandé à prolonger (ma demande vaut acceptation).
  if exists (
       select 1 from public.friend_settings fs
       where fs.user_id = v_other and fs.friend_id = v_uid and fs.allow_auto_search
     )
     or v_row.extension_requested_by = v_other then
    update public.search_sessions
    set expires_at = expires_at + make_interval(mins => v_minutes),
        extended_minutes = extended_minutes + v_minutes,
        extended_by = v_uid,
        extension_requested_by = null,
        extension_requested_at = null,
        reminder_sent_at = null
    where id = v_row.id
    returning * into v_row;
    return jsonb_build_object('status', 'extended', 'minutes', v_minutes, 'session', to_jsonb(v_row));
  end if;

  -- Sinon : demande à l'autre (une seule à la fois).
  if v_row.extension_requested_by is null then
    update public.search_sessions
    set extension_requested_by = v_uid, extension_requested_at = now()
    where id = v_row.id
    returning * into v_row;
  end if;
  return jsonb_build_object('status', 'requested', 'minutes', v_minutes, 'session', to_jsonb(v_row));
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. respond_extension
-- -----------------------------------------------------------------------------
create or replace function public.respond_extension(p_session_id uuid, p_accept boolean)
returns public.search_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_row public.search_sessions;
  v_minutes integer;
begin
  select * into v_row
  from public.search_sessions s
  where s.id = p_session_id and v_uid in (s.requester_id, s.target_id)
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'search_not_found', detail = 'Recherche introuvable.';
  end if;
  if v_row.status <> 'active' or v_row.expires_at <= now() then
    raise exception using errcode = 'P0001', message = 'search_not_active',
      detail = 'Cette recherche n''est plus active.';
  end if;
  if v_row.extension_requested_by is null or v_row.extension_requested_by = v_uid then
    raise exception using errcode = 'P0001', message = 'no_extension_request',
      detail = 'Aucune demande de prolongation à laquelle répondre.';
  end if;

  if p_accept then
    v_minutes := private.extension_minutes(v_row.target_id);
    update public.search_sessions
    set expires_at = expires_at + make_interval(mins => v_minutes),
        extended_minutes = extended_minutes + v_minutes,
        extended_by = v_row.extension_requested_by,
        reminder_sent_at = null
    where id = v_row.id;
  end if;

  -- La demande est effacée dans un second temps : le trigger de notification voit
  -- d'abord la prolongation (avec le demandeur), puis la demande close.
  update public.search_sessions
  set extension_requested_by = null, extension_requested_at = null
  where id = v_row.id
  returning * into v_row;
  return v_row;
end;
$$;

revoke execute on function public.extend_session(uuid) from public, anon;
revoke execute on function public.respond_extension(uuid, boolean) from public, anon;
grant execute on function public.extend_session(uuid) to authenticated;
grant execute on function public.respond_extension(uuid, boolean) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Rappel 5 min avant la fin (chaque minute)
-- -----------------------------------------------------------------------------
create or replace function private.send_expiry_reminders()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.search_sessions
  set reminder_sent_at = now()
  where status = 'active'
    and reminder_sent_at is null
    and expires_at > now()
    and expires_at <= now() + interval '5 minutes';
$$;

revoke execute on function private.send_expiry_reminders() from public, anon, authenticated;

select cron.schedule('search-expiry-reminders', '* * * * *', 'select private.send_expiry_reminders()');

-- -----------------------------------------------------------------------------
-- 5. Notifications : demande de prolongation, prolongation, rappel
-- -----------------------------------------------------------------------------
-- Envoi générique vers send-push (mêmes secrets Vault que private.enqueue_push).
create or replace function private.post_push(p_type text, p_table text, p_record jsonb, p_old jsonb)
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
    raise log 'post_push: secrets Vault project_url / push_webhook_secret absents, push ignoré';
    return;
  end if;
  perform net.http_post(
    url := rtrim(v_project_url, '/') || '/functions/v1/send-push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret),
    body := jsonb_build_object('type', p_type, 'table', p_table, 'record', p_record, 'old_record', p_old),
    timeout_milliseconds := 5000
  );
end;
$$;

revoke execute on function private.post_push(text, text, jsonb, jsonb) from public, anon, authenticated;

create or replace function private.enqueue_session_event_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Les changements de statut ont leur propre trigger (search_sessions_push).
  if new.status is distinct from old.status then
    return new;
  end if;
  if new.extension_requested_by is distinct from old.extension_requested_by and new.extension_requested_by is not null
     or new.extended_minutes > old.extended_minutes
     or old.reminder_sent_at is null and new.reminder_sent_at is not null then
    perform private.post_push('UPDATE', 'search_sessions', to_jsonb(new), to_jsonb(old));
  end if;
  return new;
end;
$$;

revoke execute on function private.enqueue_session_event_push() from public, anon, authenticated;

create trigger search_sessions_event_push
  after update of extension_requested_by, extended_minutes, reminder_sent_at on public.search_sessions
  for each row execute function private.enqueue_session_event_push();

-- -----------------------------------------------------------------------------
-- 6. Notification de test
-- -----------------------------------------------------------------------------
create or replace function public.send_test_notification()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  perform private.consume_rate_limit('test_push', 5, interval '1 hour');
  perform private.post_push('TEST', 'test', jsonb_build_object('user_id', v_uid), null);
end;
$$;

revoke execute on function public.send_test_notification() from public, anon;
grant execute on function public.send_test_notification() to authenticated;

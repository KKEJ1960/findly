-- =============================================================================
-- Retrouve-moi — Prompt 4 (partie base de données) : déclenchement des push
-- =============================================================================
-- À chaque événement important, la base appelle l'Edge Function `send-push`
-- (via pg_net, en asynchrone : n'impacte pas la transaction).
--
-- Prérequis, À FAIRE UNE FOIS dans le SQL Editor du projet distant :
--   select vault.create_secret('https://<ref-projet>.supabase.co', 'project_url');
--   select vault.create_secret('<secret-long-et-aleatoire>', 'push_webhook_secret');
-- Le même secret doit être défini côté Edge Function :
--   npx supabase secrets set PUSH_WEBHOOK_SECRET=<secret-long-et-aleatoire>
-- Tant que ces secrets n'existent pas, aucun appel n'est fait (pas d'erreur).
-- =============================================================================

create extension if not exists pg_net with schema extensions;

create or replace function private.enqueue_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project_url text;
  v_secret text;
begin
  -- Filtre les événements qui méritent une notification.
  if tg_op = 'UPDATE' then
    if new.status is not distinct from old.status then
      return new;
    end if;
    -- (comparaison en texte : `status` n'a pas le même type enum selon la table)
    if tg_table_name = 'friendships' and new.status::text <> 'accepted' then
      return new;
    end if;
  end if;

  select ds.decrypted_secret into v_project_url
  from vault.decrypted_secrets ds where ds.name = 'project_url';
  select ds.decrypted_secret into v_secret
  from vault.decrypted_secrets ds where ds.name = 'push_webhook_secret';

  if v_project_url is null or v_secret is null then
    raise log 'enqueue_push: secrets Vault project_url / push_webhook_secret absents, push ignoré';
    return new;
  end if;

  perform net.http_post(
    url := rtrim(v_project_url, '/') || '/functions/v1/send-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', v_secret
    ),
    body := jsonb_build_object(
      'type', tg_op,
      'table', tg_table_name,
      'record', to_jsonb(new),
      'old_record', case when tg_op = 'UPDATE' then to_jsonb(old) end
    ),
    timeout_milliseconds := 5000
  );

  return new;
end;
$$;

revoke execute on function private.enqueue_push() from public, anon, authenticated;

create trigger search_sessions_push
  after insert or update of status on public.search_sessions
  for each row execute function private.enqueue_push();

create trigger friendships_push
  after insert or update of status on public.friendships
  for each row execute function private.enqueue_push();

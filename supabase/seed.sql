-- Exécuté uniquement en LOCAL (npx supabase start / db reset), jamais sur le projet distant.
-- Permet aux triggers d'appeler l'Edge Function locale `send-push`.
select vault.create_secret('http://host.docker.internal:54321', 'project_url');
select vault.create_secret('secret-local-de-dev', 'push_webhook_secret');

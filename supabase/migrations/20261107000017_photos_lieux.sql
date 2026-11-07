-- =============================================================================
-- Findly — migration 17 : photos des lieux (Cloudinary)
-- =============================================================================
-- Les photos sont chez Cloudinary (type « authenticated » : jamais publiques).
-- La base ne garde que places.photo_public_id (findly/{user_id}/{place_id}/photo).
-- L'Edge Function place-photo (seule à connaître CLOUDINARY_API_SECRET) appelle,
-- AVEC le jeton de l'utilisateur :
--   - place_photo_upload_access : propriétaire seulement, 30 envois par jour ;
--   - place_photos_visible      : propriétaire OU destinataire d'un partage.
-- Suppression : quand un lieu est supprimé (y compris par delete_my_account, en
-- cascade) ou que sa photo est retirée, la base demande à place-photo de
-- supprimer le fichier chez Cloudinary (pg_net + secrets Vault, comme send-push).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Signature d'envoi : propriétaire, compte complet, 30 envois / jour
-- -----------------------------------------------------------------------------
create or replace function public.place_photo_upload_access(p_place_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  if not exists (select 1 from public.places p where p.id = p_place_id and p.user_id = v_uid) then
    raise exception using errcode = 'P0001', message = 'place_not_found',
      detail = 'Ce lieu n''existe pas ou ne t''appartient pas.';
  end if;
  perform private.consume_rate_limit('photo_upload', 30, interval '1 day');
  return v_uid;
end;
$$;

revoke execute on function public.place_photo_upload_access(uuid) from public, anon;
grant execute on function public.place_photo_upload_access(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Photos visibles : mes lieux et ceux qu'on m'a partagés (50 au plus par appel)
-- -----------------------------------------------------------------------------
create or replace function public.place_photos_visible(p_place_ids uuid[])
returns table (place_id uuid, photo_public_id text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  if coalesce(array_length(p_place_ids, 1), 0) > 50 then
    raise exception using errcode = 'P0001', message = 'too_many_places', detail = '50 lieux au plus par demande.';
  end if;
  return query
    select p.id, p.photo_public_id
    from public.places p
    where p.id = any (p_place_ids)
      and p.photo_public_id is not null
      and (p.user_id = v_uid
           or exists (select 1 from public.place_shares s where s.place_id = p.id and s.shared_with = v_uid));
end;
$$;

revoke execute on function public.place_photos_visible(uuid[]) from public, anon;
grant execute on function public.place_photos_visible(uuid[]) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Suppression chez Cloudinary (lieu supprimé, ou photo retirée)
-- -----------------------------------------------------------------------------
create or replace function private.request_photo_delete(p_public_id text)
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
    raise log 'request_photo_delete: secrets Vault absents, suppression ignorée';
    return;
  end if;
  perform net.http_post(
    url := rtrim(v_project_url, '/') || '/functions/v1/place-photo',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret),
    body := jsonb_build_object('action', 'delete', 'publicId', p_public_id),
    timeout_milliseconds := 10000
  );
end;
$$;

revoke execute on function private.request_photo_delete(text) from public, anon, authenticated;

create or replace function private.on_place_photo_gone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.photo_public_id is not null then
      perform private.request_photo_delete(old.photo_public_id);
    end if;
    return old;
  end if;
  if old.photo_public_id is not null and new.photo_public_id is null then
    perform private.request_photo_delete(old.photo_public_id);
  end if;
  return new;
end;
$$;

revoke execute on function private.on_place_photo_gone() from public, anon, authenticated;

create trigger places_photo_delete
  after delete or update of photo_public_id on public.places
  for each row execute function private.on_place_photo_gone();

-- =============================================================================
-- Findly — migration 16 : notification « {prénom} t'a partagé un lieu : {nom} »
-- =============================================================================
-- À chaque nouveau partage (place_shares), la base prévient l'Edge Function
-- send-push (même mécanisme que les recherches : pg_net + secrets Vault).
-- Le message ouvre la fiche du lieu (/lieux/:id). Aucune coordonnée n'est envoyée.
-- =============================================================================

create or replace function private.enqueue_place_share_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place public.places;
begin
  select * into v_place from public.places p where p.id = new.place_id;
  if not found then
    return new;
  end if;
  perform private.post_push(
    'INSERT',
    'place_shares',
    jsonb_build_object(
      'place_id', new.place_id,
      'shared_with', new.shared_with,
      'owner_id', v_place.user_id,
      'place_name', v_place.name
    ),
    null
  );
  return new;
end;
$$;

revoke execute on function private.enqueue_place_share_push() from public, anon, authenticated;

create trigger place_shares_push
  after insert on public.place_shares
  for each row execute function private.enqueue_place_share_push();

-- =============================================================================
-- Findly — migration 18 : « Enregistrer dans mon carnet » une seule fois
-- =============================================================================
-- Le destinataire d'un partage enregistre le lieu : la base crée SA copie (sans la
-- photo) et retire le partage, dans la même transaction. Le lieu disparaît donc
-- de « Partagés avec moi » et ne peut pas être enregistré deux fois.
-- Code d'erreur : place_not_found (plus de partage : déjà enregistré ou retiré).
-- =============================================================================

create or replace function public.save_shared_place(p_place_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_place public.places;
  v_new uuid;
begin
  -- Le partage doit exister (verrouillé : deux appuis rapides ne font qu'une copie).
  perform 1 from public.place_shares s
  where s.place_id = p_place_id and s.shared_with = v_uid
  for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'place_not_found',
      detail = 'Ce lieu est déjà dans ton carnet, ou il ne t''est plus partagé.';
  end if;

  select * into v_place from public.places p where p.id = p_place_id;

  -- La copie passe par les mêmes règles qu'une création (compte complet, 200 lieux).
  insert into public.places (user_id, name, note, icon, color, lat, lng, accuracy_m)
  values (v_uid, v_place.name, v_place.note, v_place.icon, v_place.color, v_place.lat, v_place.lng, v_place.accuracy_m)
  returning id into v_new;

  delete from public.place_shares s where s.place_id = p_place_id and s.shared_with = v_uid;
  return v_new;
end;
$$;

revoke execute on function public.save_shared_place(uuid) from public, anon;
grant execute on function public.save_shared_place(uuid) to authenticated;

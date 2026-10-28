-- =============================================================================
-- Findly — Pseudo (@username) et fin d'onboarding
-- =============================================================================
-- profiles.username : unique, 3 à 20 caractères parmi a-z, 0-9 et _ ; null tant
-- que l'onboarding n'est pas terminé (invités arrivés par un lien de demande).
--
-- RPC :
--   is_username_available(p_username)            → boolean (vérification en direct)
--   complete_onboarding(p_display_name, p_username) → profil mis à jour, onboarded = true
-- Codes d'erreur (error.message) : invalid_display_name, invalid_username, username_taken
-- =============================================================================

alter table public.profiles add column username text;

alter table public.profiles
  add constraint profiles_username_format check (username ~ '^[a-z0-9_]{3,20}$');

-- Plusieurs NULL autorisés ; unicité stricte sinon (déjà en minuscules par la contrainte).
create unique index profiles_username_key on public.profiles (username);

-- -----------------------------------------------------------------------------
-- Disponibilité d'un pseudo (la RLS cache les profils des inconnus : security definer)
-- -----------------------------------------------------------------------------
create or replace function public.is_username_available(p_username text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  if p_username is null or p_username !~ '^[a-z0-9_]{3,20}$' then
    return false;
  end if;
  return not exists (
    select 1 from public.profiles p
    where p.username = p_username and p.id <> v_uid
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Fin d'onboarding : prénom + pseudo + onboarded, en une seule opération
-- -----------------------------------------------------------------------------
create or replace function public.complete_onboarding(p_display_name text, p_username text)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_name text := trim(p_display_name);
  v_row public.profiles;
begin
  if v_name is null or char_length(v_name) not between 1 and 30 then
    raise exception using errcode = 'P0001', message = 'invalid_display_name',
      detail = 'Le prénom doit faire entre 1 et 30 caractères.';
  end if;

  if p_username is null or p_username !~ '^[a-z0-9_]{3,20}$' then
    raise exception using errcode = 'P0001', message = 'invalid_username',
      detail = 'Le pseudo doit faire 3 à 20 caractères : lettres minuscules, chiffres ou _.';
  end if;

  begin
    update public.profiles
    set display_name = v_name, username = p_username, onboarded = true
    where id = v_uid
    returning * into v_row;
  exception when unique_violation then
    raise exception using errcode = 'P0001', message = 'username_taken',
      detail = 'Ce pseudo vient d''être pris. Choisis-en un autre.';
  end;

  return v_row;
end;
$$;

revoke execute on function public.is_username_available(text) from public, anon;
revoke execute on function public.complete_onboarding(text, text) from public, anon;
grant execute on function public.is_username_available(text) to authenticated;
grant execute on function public.complete_onboarding(text, text) to authenticated;

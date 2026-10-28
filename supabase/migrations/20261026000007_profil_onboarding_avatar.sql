-- =============================================================================
-- Findly — Profil : onboarding + couleur d'avatar
-- =============================================================================
-- profiles.onboarded    : false tant que l'utilisateur n'a pas terminé l'écran
--                         /bienvenue. Il le passe à true lui-même (UPDATE autorisé
--                         sur display_name et onboarded uniquement).
-- profiles.avatar_color : tirée au hasard à la création, parmi 5 couleurs du design
--                         system. Les initiales sont toujours affichées en #121110.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Couleur d'avatar
-- -----------------------------------------------------------------------------
create or replace function private.random_avatar_color()
returns text
language sql
volatile
set search_path = ''
as $$
  select (array['#FF5A1F', '#3EE0B0', '#F2C94C', '#F7F2EA', '#8FB8FF'])[1 + floor(random() * 5)::int];
$$;

revoke execute on function private.random_avatar_color() from public, anon, authenticated;

alter table public.profiles add column avatar_color text;

-- Profils existants : une couleur au hasard chacun.
update public.profiles set avatar_color = private.random_avatar_color();

alter table public.profiles
  alter column avatar_color set default private.random_avatar_color(),
  alter column avatar_color set not null,
  add constraint profiles_avatar_color_check
    check (avatar_color in ('#FF5A1F', '#3EE0B0', '#F2C94C', '#F7F2EA', '#8FB8FF'));

-- -----------------------------------------------------------------------------
-- Onboarding
-- -----------------------------------------------------------------------------
alter table public.profiles add column onboarded boolean not null default false;

-- Profils existants qui ont déjà choisi un nom : considérés comme onboardés.
update public.profiles set onboarded = true where display_name <> 'Anonyme';

grant update (display_name, onboarded) on public.profiles to authenticated;

-- -----------------------------------------------------------------------------
-- Trigger de création de profil : couleur et onboarding explicites
-- -----------------------------------------------------------------------------
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, avatar_color, onboarded)
  values (
    new.id,
    coalesce(left(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), 40), 'Anonyme'),
    private.random_avatar_color(),
    false
  );
  return new;
end;
$$;

revoke execute on function private.handle_new_user() from public, anon, authenticated;

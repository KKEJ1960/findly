-- =============================================================================
-- Findly — migration 14 : choisir la couleur du fond de son avatar
-- =============================================================================
-- Le créateur d'avatar propose les 5 couleurs de la palette. La contrainte
-- profiles_avatar_color_check (migration 7) refuse toute autre valeur, et la RLS
-- (profiles_update_self) limite la modification à son propre profil.
-- =============================================================================

grant update (avatar_color) on public.profiles to authenticated;

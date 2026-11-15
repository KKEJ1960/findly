-- =============================================================================
-- Findly — migration 24 : ignorer un lieu qu'on m'a partagé
-- =============================================================================
-- Le destinataire peut retirer un partage reçu (la croix sur le lieu), sans
-- l'enregistrer ni y aller. Le propriétaire n'est pas prévenu ; il peut le
-- repartager plus tard s'il le souhaite.
-- =============================================================================

create policy "place_shares_delete_recipient" on public.place_shares
  for delete to authenticated
  using (shared_with = (select auth.uid()));

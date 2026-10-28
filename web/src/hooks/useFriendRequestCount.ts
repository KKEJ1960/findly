import { useRealtime } from '../realtime/useRealtime'

/** Demandes d'ami reçues en attente (badge de l'onglet Amis), lues depuis RealtimeProvider. */
export function useFriendRequestCount(): number {
  return useRealtime().friendRequestCount
}

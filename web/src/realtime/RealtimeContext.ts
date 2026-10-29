import { createContext } from 'react'
import type { SearchDetails } from '../lib/api'

export type RealtimeValue = {
  /** Incrémenté à chaque changement des amitiés de l'utilisateur (demandes, acceptations…). */
  friendshipsVersion: number
  /** Incrémenté à chaque changement de ses recherches (reçues ou envoyées). */
  searchesVersion: number
  /** Demandes d'ami reçues en attente (badge de l'onglet Amis). */
  friendRequestCount: number
  /** À appeler après avoir accepté ou refusé une demande (un refus ne déclenche aucun événement). */
  refreshFriendRequests: () => void
  /** Demande de recherche reçue, en attente de ma réponse. null sinon. */
  incomingSearch: SearchDetails | null
  /** Recherche active (dans un sens ou dans l'autre), retrouvée au lancement. null sinon. */
  activeSearch: SearchDetails | null
}

export const RealtimeContext = createContext<RealtimeValue | null>(null)

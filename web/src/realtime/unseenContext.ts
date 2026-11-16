import { createContext, useContext } from 'react'
import type { TabKey } from '../lib/notifications'

export type UnseenValue = {
  /** Nombre total de nouveautés non vues (chiffre de l'icône de l'appli). */
  total: number
  /** Nouveautés par onglet de la barre du bas. */
  byTab: Record<TabKey, number>
  /** Une page (« /sortir/<id> ») a-t-elle du nouveau ? */
  has: (path: string) => boolean
  /** Nombre de nouveautés dont la page commence par ce chemin (« /sortir »). */
  countUnder: (prefix: string) => number
  /** J'ai ouvert cette page : ses nouveautés sont vues. */
  seen: (path: string) => void
}

const EMPTY: UnseenValue = { total: 0, byTab: { home: 0, friends: 0, places: 0 }, has: () => false, countUnder: () => 0, seen: () => {} }

export const UnseenContext = createContext<UnseenValue>(EMPTY)

export const useUnseen = () => useContext(UnseenContext)


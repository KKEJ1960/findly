import { useCallback, useEffect, useRef, useState } from 'react'
import { countIncomingRequests, getOpenSearch, listMyFriends, type Friend, type OpenSearch } from '../lib/api'
import { useRealtime } from '../realtime/useRealtime'

export type HomeData = {
  friends: Friend[] | null // null tant que le premier chargement n'est pas fini
  requestCount: number
  openSearch: OpenSearch | null
  error: Error | null
}

const INITIAL: HomeData = { friends: null, requestCount: 0, openSearch: null, error: null }

/**
 * Données de l'accueil, rechargées quand RealtimeProvider signale un changement
 * (amitiés, recherches, retour sur l'app). Aucun canal ouvert ici.
 */
export function useHomeData(userId: string | null): HomeData {
  const [data, setData] = useState<HomeData>(INITIAL)
  const requestId = useRef(0)
  const { friendshipsVersion, searchesVersion } = useRealtime()

  const reload = useCallback(async () => {
    if (!userId) return
    const id = ++requestId.current
    try {
      const [friends, requestCount, openSearch] = await Promise.all([
        listMyFriends(),
        countIncomingRequests(userId),
        getOpenSearch(userId),
      ])
      if (id === requestId.current) setData({ friends, requestCount, openSearch, error: null })
    } catch (err) {
      if (id === requestId.current) {
        setData((prev) => ({ ...prev, friends: prev.friends ?? [], error: err instanceof Error ? err : new Error(String(err)) }))
      }
    }
  }, [userId])

  // Plusieurs événements arrivent souvent ensemble : un seul rechargement.
  useEffect(() => {
    if (!userId) return
    const timer = setTimeout(() => void reload(), friendshipsVersion + searchesVersion === 0 ? 0 : 250)
    return () => clearTimeout(timer)
  }, [userId, reload, friendshipsVersion, searchesVersion])

  return data
}

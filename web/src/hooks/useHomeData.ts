import { useCallback, useEffect, useRef, useState } from 'react'
import {
  countIncomingRequests,
  getOpenSearch,
  listMyFriends,
  subscribeToMyActivity,
  type Friend,
  type OpenSearch,
} from '../lib/api'

export type HomeData = {
  friends: Friend[] | null // null tant que le premier chargement n'est pas fini
  requestCount: number
  openSearch: OpenSearch | null
  error: Error | null
}

const INITIAL: HomeData = { friends: null, requestCount: 0, openSearch: null, error: null }

/** Données de l'accueil, rechargées en temps réel (postgres_changes) et au retour sur l'app. */
export function useHomeData(userId: string | null): HomeData {
  const [data, setData] = useState<HomeData>(INITIAL)
  const requestId = useRef(0)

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

  useEffect(() => {
    if (!userId) return
    void reload()

    // Plusieurs événements arrivent souvent ensemble : un seul rechargement.
    let timer: ReturnType<typeof setTimeout> | undefined
    const scheduleReload = () => {
      clearTimeout(timer)
      timer = setTimeout(() => void reload(), 250)
    }
    const unsubscribe = subscribeToMyActivity(userId, scheduleReload)
    const onVisible = () => {
      if (document.visibilityState === 'visible') scheduleReload()
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      clearTimeout(timer)
      unsubscribe()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [userId, reload])

  return data
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { getSearch, type SearchDetails } from '../lib/api'
import { useRealtime } from '../realtime/useRealtime'

/**
 * Une recherche et l'autre participant, rechargés à chaque changement signalé par
 * RealtimeProvider (acceptation, refus, fin…) et au retour sur l'app (règle 2 de
 * docs/realtime-securite.md). `details` : undefined pendant le chargement, null si introuvable.
 */
export function useSearchDetails(sessionId: string | undefined, userId: string | null) {
  const [details, setDetails] = useState<SearchDetails | null | undefined>(undefined)
  const [error, setError] = useState<Error | null>(null)
  const { searchesVersion } = useRealtime()
  const requestId = useRef(0)

  const reload = useCallback(async () => {
    if (!sessionId || !userId) return
    const id = ++requestId.current
    try {
      const found = await getSearch(sessionId, userId)
      if (id === requestId.current) {
        setDetails(found)
        setError(null)
      }
    } catch (err) {
      if (id === requestId.current) setError(err instanceof Error ? err : new Error(String(err)))
    }
  }, [sessionId, userId])

  useEffect(() => {
    void reload()
  }, [reload, searchesVersion])

  // Expiration : relire l'état à l'échéance (le cron passe la session à « expired »).
  const expiresAt = details?.session.expires_at
  const status = details?.session.status
  useEffect(() => {
    if (!expiresAt || (status !== 'pending' && status !== 'active')) return
    const ms = new Date(expiresAt).getTime() - Date.now()
    const timer = setTimeout(() => void reload(), Math.max(0, ms) + 1500)
    return () => clearTimeout(timer)
  }, [expiresAt, status, reload])

  return { details, error, reload }
}

/** Une session encore ouverte côté horloge locale (le statut peut tarder à suivre). */
export function isLive(details: SearchDetails | null | undefined, now: number): boolean {
  if (!details) return false
  const { status, expires_at } = details.session
  return (status === 'pending' || status === 'active') && new Date(expires_at).getTime() > now
}

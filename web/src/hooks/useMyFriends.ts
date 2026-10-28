import { useCallback, useEffect, useState } from 'react'
import { listMyFriends, type Friend } from '../lib/api'
import { useRealtime } from '../realtime/useRealtime'

/**
 * Mes potes, rechargés quand RealtimeProvider signale un changement d'amitié
 * (aucun canal ouvert ici). `friends` vaut null pendant le chargement.
 */
export function useMyFriends(userId: string | null) {
  const [friends, setFriends] = useState<Friend[] | null>(null)
  const [error, setError] = useState<Error | null>(null)
  const { friendshipsVersion } = useRealtime()

  const reload = useCallback(async () => {
    try {
      setFriends(await listMyFriends())
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)))
      setFriends((prev) => prev ?? [])
    }
  }, [])

  useEffect(() => {
    if (userId) void reload()
  }, [userId, reload, friendshipsVersion])

  return { friends, error, reload }
}

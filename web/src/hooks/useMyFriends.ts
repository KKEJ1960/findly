import { useCallback, useEffect, useState } from 'react'
import { listMyFriends, subscribeToMyActivity, type Friend } from '../lib/api'

/** Mes potes, rechargés en temps réel (amitiés et recherches). `friends` vaut null pendant le chargement. */
export function useMyFriends(userId: string | null) {
  const [friends, setFriends] = useState<Friend[] | null>(null)
  const [error, setError] = useState<Error | null>(null)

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
    if (!userId) return
    void reload()
    return subscribeToMyActivity(userId, () => void reload())
  }, [userId, reload])

  return { friends, error, reload }
}

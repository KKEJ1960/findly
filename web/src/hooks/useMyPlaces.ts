import { useCallback, useEffect, useState } from 'react'
import { cachedPlaces, listMyPlaces, rememberPlaces, type Place } from '../lib/places'

/**
 * Mes lieux (null pendant le chargement). Gardés sur l'appareil : sans réseau,
 * on affiche la dernière copie (offline = true).
 */
export function useMyPlaces(userId: string | null) {
  const [places, setPlaces] = useState<Place[] | null>(null)
  const [error, setError] = useState(false)
  const [offline, setOffline] = useState(false)

  const reload = useCallback(async () => {
    if (!userId) return
    try {
      const list = await listMyPlaces(userId)
      rememberPlaces(userId, list)
      setPlaces(list)
      setError(false)
      setOffline(false)
    } catch {
      const cached = cachedPlaces(userId)
      if (cached) {
        setPlaces(cached)
        setOffline(true)
      } else {
        setError(true)
        setPlaces((p) => p ?? [])
      }
    }
  }, [userId])

  useEffect(() => {
    void reload()
  }, [reload])

  return { places, error, offline, reload }
}

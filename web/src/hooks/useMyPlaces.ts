import { useCallback, useEffect, useState } from 'react'
import { listMyPlaces, type Place } from '../lib/places'

/** Mes lieux (null pendant le chargement). */
export function useMyPlaces(userId: string | null) {
  const [places, setPlaces] = useState<Place[] | null>(null)
  const [error, setError] = useState(false)

  const reload = useCallback(async () => {
    if (!userId) return
    try {
      setPlaces(await listMyPlaces(userId))
      setError(false)
    } catch {
      setError(true)
      setPlaces((p) => p ?? [])
    }
  }, [userId])

  useEffect(() => {
    void reload()
  }, [reload])

  return { places, error, reload }
}

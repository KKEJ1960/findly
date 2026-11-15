import { useEffect, useState } from 'react'
import { eventsAtMyPlaces } from '../lib/events'

/** Nombre de rendez-vous à côté de mes fanions cette semaine (null : inconnu). Aucune position utilisée. */
export function useOutingTeaser(enabled: boolean): number | null {
  const [count, setCount] = useState<number | null>(null)
  useEffect(() => {
    if (!enabled) return
    let alive = true
    eventsAtMyPlaces(7)
      .then((list) => {
        if (alive) setCount(list.length)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [enabled])
  return count
}

import { useEffect, useState } from 'react'
import { eventsNear } from '../lib/events'

/**
 * Nombre de sorties aujourd'hui autour de moi (5 km), pour la carte « Sortir » de l'accueil.
 * Seulement si la localisation est DÉJÀ autorisée (aucune demande d'autorisation ici) ;
 * position approximative, jamais enregistrée. null : inconnu.
 */
export function useTonightCount(enabled: boolean): number | null {
  const [count, setCount] = useState<number | null>(null)

  useEffect(() => {
    if (!enabled || !('geolocation' in navigator) || !navigator.permissions) return
    let alive = true
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((perm) => {
        if (perm.state !== 'granted' || !alive) return
        navigator.geolocation.getCurrentPosition(
          (p) => {
            eventsNear({ lat: p.coords.latitude, lng: p.coords.longitude, radiusM: 5000, period: 'today', limit: 100 })
              .then((list) => {
                if (alive) setCount(list.length)
              })
              .catch(() => {})
          },
          () => {},
          { enableHighAccuracy: false, maximumAge: 10 * 60_000, timeout: 15_000 },
        )
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [enabled])

  return count
}

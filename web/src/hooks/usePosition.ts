import { useCallback, useEffect, useState } from 'react'
import type { LatLng } from '../lib/geo'

/** heading : direction de déplacement donnée par le GPS (0 = nord), speed en m/s ; null à l'arrêt. */
export type Fix = LatLng & { accuracy: number; at: number; heading: number | null; speed: number | null }
export type PositionStatus = 'idle' | 'locating' | 'ok' | 'denied' | 'unavailable' | 'unsupported'

/**
 * Ma position en direct (haute précision), pour Mes lieux : planter un fanion,
 * distances, guidage. Elle reste en mémoire dans cet écran : jamais envoyée ni
 * enregistrée. Le suivi s'arrête dès que l'écran se ferme (ou enabled = false).
 */
export function usePosition(enabled = true) {
  const supported = typeof navigator !== 'undefined' && 'geolocation' in navigator
  const [fix, setFix] = useState<Fix | null>(null)
  const [status, setStatus] = useState<PositionStatus>(supported ? 'idle' : 'unsupported')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!enabled || !supported) return
    setStatus((s) => (s === 'ok' ? s : 'locating'))
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const { heading, speed } = p.coords
        setFix({
          lat: p.coords.latitude,
          lng: p.coords.longitude,
          accuracy: p.coords.accuracy,
          at: p.timestamp || Date.now(),
          heading: heading !== null && Number.isFinite(heading) && (speed ?? 0) > 0.7 ? heading : null,
          speed: speed !== null && Number.isFinite(speed) ? speed : null,
        })
        setStatus('ok')
      },
      (error) => {
        if (error.code === error.PERMISSION_DENIED) setStatus('denied')
        else setStatus((s) => (s === 'ok' ? s : 'unavailable'))
      },
      // Pas de position en cache : chaque mise à jour est une vraie mesure (guidage fluide).
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 },
    )
    return () => navigator.geolocation.clearWatch(id)
  }, [enabled, supported, attempt])

  // Position introuvable : nouvel essai automatique toutes les 15 s.
  useEffect(() => {
    if (status !== 'unavailable') return
    const timer = setTimeout(() => setAttempt((a) => a + 1), 15_000)
    return () => clearTimeout(timer)
  }, [status])

  const retry = useCallback(() => setAttempt((a) => a + 1), [])
  return { fix, status, retry }
}

import { useEffect, useRef } from 'react'
import { distanceMeters, type LatLng } from '../lib/geo'
import { addGuidedTrip } from '../lib/stats'

/**
 * Additionne la distance parcourue pendant un guidage et l'ajoute aux statistiques
 * à la fin (Quitter, arrivée, fermeture de l'écran). Seul le TOTAL en mètres est
 * envoyé : aucune position n'est enregistrée.
 */
export function useGuidedDistance(active: boolean, position: LatLng | null) {
  const total = useRef(0)
  const last = useRef<LatLng | null>(null)

  const lat = position?.lat
  const lng = position?.lng
  useEffect(() => {
    if (!active || lat === undefined || lng === undefined) return
    const here = { lat, lng }
    if (last.current) {
      const step = distanceMeters(last.current, here)
      // Bruit du GPS (< 2 m) et sauts impossibles (> 150 m entre deux mesures) ignorés.
      if (step < 2) return
      if (step <= 150) total.current += step
    }
    last.current = here
  }, [active, lat, lng])

  useEffect(() => {
    if (!active) return
    total.current = 0
    last.current = null
    return () => {
      const meters = total.current
      total.current = 0
      last.current = null
      void addGuidedTrip(meters).catch(() => {})
    }
  }, [active])
}

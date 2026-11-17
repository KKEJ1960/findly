import { useEffect, useRef, useState } from 'react'
import { distanceMeters, isInIleDeFrance, type LatLng } from '../lib/geo'
import { buildTrack, snapToTrack } from '../lib/navigation'
import {
  fetchDepartures,
  fetchRoute,
  RouteError,
  routeAccessKey,
  type Departure,
  type RideLeg,
  type RouteAccess,
  type RouteErrorCode,
  type RouteResult,
} from '../lib/route'

/** Recalcul au plus toutes les 45 s (limite de 60 itinéraires / h côté serveur). */
const MIN_REPLAN_MS = 45_000
/** Recalcul de routine (horaires temps réel) : toutes les 3 min. */
const ROUTINE_REPLAN_MS = 180_000
/** On a bougé de plus de 400 m depuis le dernier calcul : nouveau trajet depuis ici. */
const MOVED_M = 400
/**
 * La destination a beaucoup bougé (position de l'ami d'abord connue à la ville près, puis au
 * quartier près) : nouveau trajet tout de suite, sans attendre les 45 s.
 */
const TARGET_JUMP_M = 1_000
/** Prochains passages : rafraîchis toutes les 30 s quand le départ approche. */
const DEPARTURES_MS = 30_000

export type TransitState = {
  result: RouteResult | null
  loading: boolean
  error: RouteErrorCode | null
  outsideIdf: boolean
  /** Étape de bus / train dans laquelle je suis (d'après l'heure et ma position). */
  riding: RideLeg | null
  /** Prochaine montée (bus, métro, RER, train…). */
  nextRide: RideLeg | null
  /** Prochains passages en temps réel à l'arrêt de la prochaine montée. */
  departures: Departure[] | null
  /** Heure du dernier calcul (ms). */
  plannedAt: number | null
}

/**
 * Trajet en transports (Île-de-France), vivant : recalculé depuis MA position quand je
 * bouge, quand le départ prévu est passé, ou toutes les 3 min (horaires temps réel) ;
 * mais pas pendant que je suis dans le bus / le train (on suit alors l'étape en cours).
 */
export function useTransitPlan(access: RouteAccess | undefined, me: LatLng | null, to: LatLng | null, enabled: boolean): TransitState {
  const accessKey = routeAccessKey(access)
  const [result, setResult] = useState<RouteResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<RouteErrorCode | null>(null)
  const [departures, setDepartures] = useState<Departure[] | null>(null)
  const [plannedAt, setPlannedAt] = useState<number | null>(null)
  const [tick, setTick] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const last = useRef<{ at: number; from: LatLng; to: LatLng } | null>(null)
  const inFlight = useRef(false)
  const meRef = useRef(me)
  const toRef = useRef(to)
  useEffect(() => {
    meRef.current = me
    toRef.current = to
  }, [me, to])

  const outsideIdf = !!me && !!to && !(isInIleDeFrance(me) && isInIleDeFrance(to))
  const plan = result?.transit?.plan ?? null

  // Horloge : on réévalue toutes les 10 s (sans appel si rien n'a changé).
  useEffect(() => {
    if (!enabled) return
    const timer = setInterval(() => {
      setTick((t) => t + 1)
      setNow(Date.now())
    }, 10_000)
    return () => clearInterval(timer)
  }, [enabled])

  // Où en suis-je ? Dans un bus / train si l'heure est entre son départ et son arrivée
  // et que je suis à moins de 300 m de son tracé.
  let riding: RideLeg | null = null
  let nextRide: RideLeg | null = null
  if (plan && me && result) {
    for (const leg of plan.legs) {
      if (leg.kind !== 'ride') continue
      const dep = Date.parse(leg.departure)
      const arr = Date.parse(leg.arrival)
      if (!riding && now >= dep - 60_000 && now <= arr + 120_000 && leg.geometry !== null) {
        const line = result.geometry[leg.geometry]
        const snap = line ? snapToTrack(buildTrack(line), me) : null
        if (snap && snap.offset < 300) riding = leg
      }
      if (!nextRide && dep > now - 60_000 && leg !== riding) nextRide = leg
    }
  }

  // ---------------------------------------------------------------- Recalcul du trajet
  const ridingKey = riding ? `${riding.line.label}|${riding.departure}` : ''
  useEffect(() => {
    const from = meRef.current
    const target = toRef.current
    if (!enabled || !access || !from || !target || outsideIdf || inFlight.current) return
    const prev = last.current
    const since = prev ? Date.now() - prev.at : Infinity
    const targetShift = prev ? distanceMeters(prev.to, target) : Infinity
    const jumped = targetShift > TARGET_JUMP_M
    if (prev && since < MIN_REPLAN_MS && !jumped) return
    // Dans le bus / le train : on ne recalcule pas, sauf si le trajet est vieux de 10 min.
    if (ridingKey && since < 600_000 && !jumped) return
    const firstDeparture = plan?.legs.find((l): l is RideLeg => l.kind === 'ride')?.departure
    const missed = !!firstDeparture && Date.parse(firstDeparture) < Date.now() - 30_000 && !ridingKey
    const moved = prev ? distanceMeters(prev.from, from) > MOVED_M || targetShift > MOVED_M : true
    if (prev && !missed && !moved && since < ROUTINE_REPLAN_MS) return

    inFlight.current = true
    setLoading(!result)
    fetchRoute(access, from, target, 'transit')
      .then((r) => {
        last.current = { at: Date.now(), from, to: target }
        setResult(r)
        setPlannedAt(Date.now())
        setError(null)
      })
      .catch((err: unknown) => {
        last.current = { at: Date.now(), from, to: target }
        setError(err instanceof RouteError ? err.code : 'unknown')
      })
      .finally(() => {
        inFlight.current = false
        setLoading(false)
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- évalué à chaque tic / position, la règle décide
  }, [enabled, accessKey, tick, me === null, to === null, outsideIdf, ridingKey, me?.lat, me?.lng, to?.lat, to?.lng])

  // ---------------------------------------------------------------- Prochains passages
  const nextKey = nextRide?.from.id ? `${nextRide.from.id}|${nextRide.lineId}|${nextRide.direction}` : ''
  const nextDepartureAt = nextRide ? Date.parse(nextRide.departure) : 0
  useEffect(() => {
    if (!enabled || !access || !nextRide?.from.id) {
      setDepartures(null)
      return
    }
    // Seulement quand la montée approche (moins de 45 min).
    if (nextDepartureAt - Date.now() > 45 * 60_000) return
    let alive = true
    const load = () =>
      fetchDepartures(access, nextRide.from.id!, nextRide.lineId, nextRide.direction)
        .then((r) => {
          if (alive) setDepartures(r.departures.filter((d) => Date.parse(d.time) > Date.now() - 60_000))
        })
        .catch(() => {
          // Service indisponible : on garde les heures du trajet.
        })
    void load()
    const timer = setInterval(() => void load(), DEPARTURES_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé quand l'arrêt / la ligne changent
  }, [enabled, accessKey, nextKey])

  return { result: enabled ? result : null, loading, error, outsideIdf, riding, nextRide, departures, plannedAt }
}

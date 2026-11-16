import { useEffect, useRef, useState } from 'react'
import { distanceMeters, isInIleDeFrance, type LatLng } from '../lib/geo'
import { fetchRoute, RouteError, routeAccessKey, type RouteAccess, type RouteErrorCode, type RouteResult, type TravelMode } from '../lib/route'

/** Recalcul seulement si l'un des deux a bougé de plus de 100 m… */
const MOVE_THRESHOLD_M = 100
/** …et au plus une fois par minute (limite de 60 calculs / heure côté serveur). */
const MIN_INTERVAL_MS = 60_000
/** Écart minimal entre deux recalculs demandés par le guidage (hors itinéraire). */
const REROUTE_GAP_MS = 8_000

type Computed = { from: LatLng; to: LatLng; at: number; result: RouteResult }

export type RouteState = {
  result: RouteResult | null
  loading: boolean
  error: RouteErrorCode | null
  /** Transports demandés hors Île-de-France : à confier à l'appli GPS. */
  outsideIdf: boolean
}

/**
 * Itinéraire de moi vers l'ami (position telle qu'il la partage) ou vers un lieu, pour le mode choisi.
 * L'avion n'est pas calculé ici (estimation locale). Un résultat par mode est gardé :
 * revenir sur un mode déjà calculé n'appelle pas le serveur.
 */
export function useRoute(
  access: RouteAccess | undefined,
  from: LatLng | null,
  to: LatLng | null,
  mode: TravelMode,
  enabled: boolean,
  /** Guidage : pas de recalcul automatique ; un nouveau `reroute` force un calcul (8 s d'écart au moins). */
  options: { auto?: boolean; reroute?: number } = {},
): RouteState {
  const accessKey = routeAccessKey(access)
  const auto = options.auto ?? true
  const reroute = options.reroute ?? 0
  const lastReroute = useRef(0)
  const [state, setState] = useState<RouteState>({ result: null, loading: false, error: null, outsideIdf: false })
  const byMode = useRef(new Map<TravelMode, Computed>())
  const failedAt = useRef(new Map<TravelMode, { at: number; code: RouteErrorCode }>())
  const inFlight = useRef(new Set<TravelMode>())
  const modeRef = useRef(mode)
  modeRef.current = mode
  const [tick, setTick] = useState(0)

  // Réévaluer régulièrement (sans appel si rien n'a assez bougé).
  useEffect(() => {
    if (!enabled) return
    const timer = setInterval(() => setTick((t) => t + 1), 15_000)
    return () => clearInterval(timer)
  }, [enabled])

  useEffect(() => {
    if (!enabled || !access || !from || !to || mode === 'plane') return
    const outsideIdf = mode === 'transit' && !(isInIleDeFrance(from) && isInIleDeFrance(to))
    if (outsideIdf) {
      setState({ result: null, loading: false, error: null, outsideIdf: true })
      return
    }

    const previous = byMode.current.get(mode)
    if (previous) {
      setState({ result: previous.result, loading: false, error: null, outsideIdf: false })
      // Recalcul demandé par le guidage : tout de suite, ou dès que les 8 s depuis le dernier calcul sont passées
      // (un minuteur relance alors l'effet : la demande n'est jamais perdue).
      const wait = REROUTE_GAP_MS - (Date.now() - previous.at)
      const forced = reroute !== lastReroute.current && wait <= 0
      if (reroute !== lastReroute.current && !forced) {
        const timer = setTimeout(() => setTick((t) => t + 1), wait)
        return () => clearTimeout(timer)
      }
      if (forced) lastReroute.current = reroute
      else {
        if (!auto) return
        const moved = Math.max(distanceMeters(previous.from, from), distanceMeters(previous.to, to))
        if (moved < MOVE_THRESHOLD_M || Date.now() - previous.at < MIN_INTERVAL_MS) return
      }
    } else {
      // Échec récent pour ce mode : pas de nouvel essai avant une minute.
      const failure = failedAt.current.get(mode)
      if (failure && Date.now() - failure.at < MIN_INTERVAL_MS) {
        setState({ result: null, loading: false, error: failure.code, outsideIdf: false })
        return
      }
      setState({ result: null, loading: true, error: null, outsideIdf: false })
    }

    if (inFlight.current.has(mode)) return // un seul calcul à la fois par mode
    inFlight.current.add(mode)
    // Le résultat n'est affiché que si ce mode est toujours celui choisi.
    fetchRoute(access, from, to, mode)
      .then((result) => {
        byMode.current.set(mode, { from, to, at: Date.now(), result })
        if (modeRef.current === mode) setState({ result, loading: false, error: null, outsideIdf: false })
      })
      .catch((err: unknown) => {
        const code = err instanceof RouteError ? err.code : 'unknown'
        // Pas de nouvel essai avant une minute, même en cas d'échec.
        if (previous) byMode.current.set(mode, { ...previous, at: Date.now() })
        else failedAt.current.set(mode, { at: Date.now(), code })
        if (modeRef.current === mode) setState({ result: previous?.result ?? null, loading: false, error: code, outsideIdf: false })
      })
      .finally(() => inFlight.current.delete(mode))
    // from / to changent à chaque position : on ne relance que sur le mode ou le tick,
    // la règle des 100 m / 60 s décide ensuite s'il faut vraiment appeler le serveur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessKey, mode, enabled, tick, reroute, from === null, to === null])

  // Juste après un changement de mode, l'état contient encore le résultat de l'ancien :
  // on ne montre jamais un résultat calculé pour un autre mode.
  if (mode === 'plane') return { result: null, loading: false, error: null, outsideIdf: false }
  if (state.result && state.result.mode !== mode) return { result: null, loading: true, error: null, outsideIdf: false }
  if (state.outsideIdf && mode !== 'transit') return { result: null, loading: true, error: null, outsideIdf: false }
  return state
}

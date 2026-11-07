// Itinéraires : appel de l'Edge Function « route » (les clés ORS et PRIM restent
// côté serveur) et liens vers les applis GPS.
import { FunctionsHttpError } from '@supabase/supabase-js'
import type { LatLng } from './geo'
import { supabase } from './supabase'

export type RoutedMode = 'walk' | 'bike' | 'car' | 'transit'
export type TravelMode = RoutedMode | 'plane'

export const MODE_LABEL: Record<TravelMode, string> = {
  walk: 'À pied',
  bike: 'Vélo',
  car: 'Voiture',
  transit: 'Transports',
  plane: 'Avion',
}

export type TransitLine = { label: string; mode: string; color: string | null; textColor: string | null }

/** Étape du guidage pas à pas : la manœuvre a lieu au point geometry[0][wayPoints[0]]. */
export type RouteStep = {
  type: number
  instruction: string
  name: string
  distance: number
  duration: number
  wayPoints: [number, number]
  exit?: number
}

export type RouteResult = {
  mode: RoutedMode
  distance: number
  duration: number
  geometry: [number, number][][]
  transit?: { transfers: number; lines: TransitLine[] }
  steps?: RouteStep[]
}

export type RouteErrorCode =
  | 'rate_limited'
  | 'search_not_active'
  | 'place_not_found'
  | 'feature_disabled'
  | 'route_unavailable'
  | 'transit_outside_idf'
  | 'provider_quota'
  | 'provider_timeout'
  | 'unknown'

export class RouteError extends Error {
  readonly code: RouteErrorCode

  constructor(code: RouteErrorCode) {
    super(code)
    this.name = 'RouteError'
    this.code = code
  }
}

export const ROUTE_ERROR_TEXT: Record<RouteErrorCode, string> = {
  rate_limited: 'Trop de calculs d’itinéraire cette heure-ci. Réessaie un peu plus tard.',
  search_not_active: 'La recherche est terminée.',
  place_not_found: 'Ce lieu n’est plus accessible.',
  feature_disabled: 'Les itinéraires sont momentanément indisponibles. Utilise « Autre appli ».',
  route_unavailable: 'Pas d’itinéraire trouvé pour ce mode (trop loin ou inaccessible).',
  transit_outside_idf: 'Les transports sont calculés par ton appli GPS.',
  provider_quota: 'Le service d’itinéraires est saturé. Réessaie dans un moment.',
  provider_timeout: 'Le service d’itinéraires ne répond pas. Réessaie dans un moment.',
  unknown: 'Itinéraire indisponible pour le moment.',
}

const KNOWN: ReadonlySet<string> = new Set(Object.keys(ROUTE_ERROR_TEXT))

async function invoke<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>('route', { body })
  if (!error && data) return data
  let code = 'unknown'
  if (error instanceof FunctionsHttpError) {
    try {
      code = String(((await error.context.json()) as { error?: string }).error ?? 'unknown')
    } catch {
      // réponse illisible
    }
  }
  throw new RouteError((KNOWN.has(code) ? code : 'unknown') as RouteErrorCode)
}

/** Itinéraire autorisé pour une recherche active, ou vers un lieu (le mien ou partagé avec moi). */
export type RouteAccess = { sessionId: string } | { placeId: string }

export const routeAccessKey = (access: RouteAccess | undefined) =>
  !access ? '' : 'sessionId' in access ? `s:${access.sessionId}` : `p:${access.placeId}`

export function fetchRoute(access: RouteAccess, from: LatLng, to: LatLng, mode: RoutedMode): Promise<RouteResult> {
  return invoke<RouteResult>({ action: 'route', ...access, from, to, mode })
}

/** Nom proposé pour un nouveau fanion (lieu, rue ou quartier le plus proche). */
export function fetchPlaceName(point: LatLng): Promise<{ name: string | null; city: string | null }> {
  return invoke({ action: 'reverse', detail: 'place', point })
}

export function fetchCity(sessionId: string, point: LatLng): Promise<{ city: string | null; country: string | null }> {
  return invoke({ action: 'reverse', sessionId, point })
}

// ------------------------------------------------------------------ « Y aller avec… »
const GOOGLE_MODE: Record<TravelMode, string> = {
  walk: 'walking',
  bike: 'bicycling',
  car: 'driving',
  transit: 'transit',
  plane: 'driving',
}

/** Liens vers les applis GPS, vers la position TELLE QUE PARTAGÉE (arrondie). */
export function navigationLinks(destination: LatLng, mode: TravelMode) {
  const ll = `${destination.lat.toFixed(6)},${destination.lng.toFixed(6)}`
  return {
    waze: `https://waze.com/ul?ll=${ll}&navigate=yes`,
    google: `https://www.google.com/maps/dir/?api=1&destination=${ll}&travelmode=${GOOGLE_MODE[mode]}`,
    apple: `https://maps.apple.com/?daddr=${ll}`,
  }
}

/** Google Flights vers la ville de l'ami. */
export function flightSearchLink(city: string): string {
  return `https://www.google.com/travel/flights?q=${encodeURIComponent(`Vols vers ${city}`)}&hl=fr`
}

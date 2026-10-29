// Calculs géographiques purs (aucun appel réseau) : distances, précision progressive,
// Île-de-France, avion. Les coordonnées sont toujours { lat, lng } en degrés.

export type LatLng = { lat: number; lng: number }

/** Niveau de précision partagé, choisi par l'EXPÉDITEUR selon la distance entre les deux. */
export type Precision = 'ville' | 'quartier' | 'precis'

export const PRECISION_LABEL: Record<Precision, string> = {
  ville: 'Ville',
  quartier: 'Quartier',
  precis: 'Précis',
}

/** Rayon d'incertitude (m) de chaque niveau, pour le cercle affiché chez l'autre. */
export const PRECISION_RADIUS: Record<Precision, number> = {
  ville: 5000,
  quartier: 200,
  precis: 0,
}

/** Au-delà : mode longue distance (une seule position « Ville », pas de suivi). */
export const LONG_DISTANCE_M = 150_000
/** Au-delà : l'avion est proposé. */
export const PLANE_DISTANCE_M = 300_000

const EARTH_RADIUS_M = 6_371_008.8
const rad = (deg: number) => (deg * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI

/** Distance orthodromique (haversine), en mètres. */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** > 20 km : Ville ; 2 à 20 km : Quartier ; < 2 km : Précis. Sans position de l'autre : Ville. */
export function precisionFor(distance: number | null): Precision {
  if (distance === null || distance > 20_000) return 'ville'
  if (distance >= 2_000) return 'quartier'
  return 'precis'
}

/**
 * Arrondit une position sur une grille (≈ 5 km pour Ville, ≈ 200 m pour Quartier,
 * ≈ 1 m pour Précis). Une grille fixe (et non un bruit aléatoire) : envoyer plusieurs
 * fois la même zone ne permet pas de deviner la position exacte par moyenne.
 */
export function coarsen(position: LatLng, precision: Precision): LatLng {
  const stepMeters = precision === 'ville' ? 5000 : precision === 'quartier' ? 200 : 1
  const latStep = stepMeters / 111_320
  const lat = Math.round(position.lat / latStep) * latStep
  // Pas en longitude calculé sur la latitude arrondie : la grille ne dépend pas de la position exacte.
  const lngStep = latStep / Math.max(0.01, Math.cos(rad(lat)))
  const lng = Math.round(position.lng / lngStep) * lngStep
  return { lat: round6(lat), lng: round6(lng) }
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6

/** Boîte englobante de l'Île-de-France (les 8 départements, avec une petite marge). */
const IDF = { south: 48.11, north: 49.25, west: 1.44, east: 3.56 }

export function isInIleDeFrance({ lat, lng }: LatLng): boolean {
  return lat >= IDF.south && lat <= IDF.north && lng >= IDF.west && lng <= IDF.east
}

/** « 450 m », « 3,2 km », « 48 km ». */
export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`
  const km = meters / 1000
  return `${km < 10 ? km.toFixed(1).replace('.', ',') : Math.round(km).toLocaleString('fr-FR')} km`
}

/** « 7 min », « 1 h 05 », « 9 h ». */
export function formatDuration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes < 60) return `${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, '0')}`
}

/** Compte à rebours « 12:05 » (ou « 1:02:05 »). */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m)
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`
}

/** Avion : ≈ 2 h 30 d'aéroport + distance à 800 km/h (estimation grossière, affichée comme telle). */
export function flightEstimateSeconds(distance: number): number {
  return 2.5 * 3600 + (distance / 800_000) * 3600
}

/** Points d'un arc de grand cercle (pour tracer le vol). */
export function greatCircle(a: LatLng, b: LatLng, steps = 64): [number, number][] {
  const φ1 = rad(a.lat)
  const λ1 = rad(a.lng)
  const φ2 = rad(b.lat)
  const λ2 = rad(b.lng)
  const d = distanceMeters(a, b) / EARTH_RADIUS_M
  if (d === 0) return [[a.lng, a.lat]]
  const points: [number, number][] = []
  for (let i = 0; i <= steps; i++) {
    const f = i / steps
    const A = Math.sin((1 - f) * d) / Math.sin(d)
    const B = Math.sin(f * d) / Math.sin(d)
    const x = A * Math.cos(φ1) * Math.cos(λ1) + B * Math.cos(φ2) * Math.cos(λ2)
    const y = A * Math.cos(φ1) * Math.sin(λ1) + B * Math.cos(φ2) * Math.sin(λ2)
    const z = A * Math.sin(φ1) + B * Math.sin(φ2)
    points.push([deg(Math.atan2(y, x)), deg(Math.atan2(z, Math.sqrt(x * x + y * y)))])
  }
  // Pas de saut de -180 à 180 au milieu de la ligne (antiméridien).
  let previous = points[0]![0]
  for (const point of points) {
    while (point[0] - previous > 180) point[0] -= 360
    while (point[0] - previous < -180) point[0] += 360
    previous = point[0]
  }
  return points
}

/** Polygone approché d'un cercle (rayon en mètres), pour la zone d'incertitude. */
export function circlePolygon(center: LatLng, radius: number, steps = 48): [number, number][] {
  const coords: [number, number][] = []
  const dLat = radius / 111_320
  const dLng = dLat / Math.max(0.01, Math.cos(rad(center.lat)))
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * 2 * Math.PI
    coords.push([center.lng + dLng * Math.cos(t), center.lat + dLat * Math.sin(t)])
  }
  return coords
}

/** Cap (0 = nord, 90 = est) pour aller de a vers b, en degrés. */
export function bearingDegrees(a: LatLng, b: LatLng): number {
  const φ1 = rad(a.lat)
  const φ2 = rad(b.lat)
  const Δλ = rad(b.lng - a.lng)
  const y = Math.sin(Δλ) * Math.cos(φ2)
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ)
  return (deg(Math.atan2(y, x)) + 360) % 360
}

// Guidage pas à pas (logique pure, aucun appel réseau) : position calée sur
// l'itinéraire, prochaine manœuvre, phrases en français, hors itinéraire.
import { bearingDegrees, distanceMeters, type LatLng } from './geo'
import type { RoutedMode, RouteStep } from './route'

export type Track = {
  points: LatLng[]
  /** Distance cumulée (m) depuis le départ jusqu'à chaque point. */
  cum: number[]
  total: number
}

export function buildTrack(line: [number, number][]): Track {
  const points = line.map(([lng, lat]) => ({ lat, lng }))
  const cum = [0]
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1]! + distanceMeters(points[i - 1]!, points[i]!))
  return { points, cum, total: cum[cum.length - 1] ?? 0 }
}

export type Snap = {
  /** Point le plus proche sur l'itinéraire. */
  point: LatLng
  /** Distance parcourue le long de l'itinéraire (m). */
  along: number
  /** Index du tronçon [i, i+1] où l'on se trouve. */
  segment: number
  /** Écart entre ma position et l'itinéraire (m). */
  offset: number
  /** Direction de l'itinéraire à cet endroit (0 = nord). */
  bearing: number
}

/**
 * Point le plus proche sur l'itinéraire (projection locale, précise à l'échelle d'une ville).
 * `hint` : dernier tronçon connu, pour ne pas « sauter » sur une portion parallèle déjà passée.
 * `ahead` : on ne cherche pas plus loin que ça devant le dernier tronçon connu (m) : un GPS
 * imprécis ne nous téléporte pas sur une rue parallèle 300 m plus loin (mauvais virage annoncé).
 */
export function snapToTrack(track: Track, p: LatLng, hint = 0, ahead = Infinity): Snap | null {
  const n = track.points.length
  if (n === 0) return null
  if (n === 1) return { point: track.points[0]!, along: 0, segment: 0, offset: distanceMeters(p, track.points[0]!), bearing: 0 }
  const k = Math.cos((p.lat * Math.PI) / 180)
  const toXY = (q: LatLng) => [(q.lng - p.lng) * 111_320 * k, (q.lat - p.lat) * 110_540] as const
  let best: Snap | null = null
  let bestScore = Infinity
  // Mesuré depuis la fin du tronçon connu : on peut toujours passer au suivant, même après une longue ligne droite.
  const limit = (track.cum[Math.min(hint + 1, n - 1)] ?? 0) + ahead
  for (let i = 0; i < n - 1; i++) {
    if (i > hint && track.cum[i]! > limit) break
    const a = track.points[i]!
    const b = track.points[i + 1]!
    const [ax, ay] = toXY(a)
    const [bx, by] = toXY(b)
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2))
    const x = ax + t * dx
    const y = ay + t * dy
    const offset = Math.hypot(x, y)
    // Léger bonus aux tronçons à partir du dernier connu (on avance, on ne recule pas).
    const score = offset + (i < hint ? 15 : 0)
    if (score < bestScore) {
      bestScore = score
      const point = { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t }
      best = { point, along: track.cum[i]! + distanceMeters(a, point), segment: i, offset, bearing: bearingDegrees(a, b) }
    }
  }
  return best
}

export type Upcoming = {
  step: RouteStep
  /** Distance jusqu'à la manœuvre (m). */
  distance: number
  /** La manœuvre suivante, si elle arrive juste après (« Puis à droite »). */
  then: RouteStep | null
  index: number
}

/** Prochaine manœuvre devant moi. */
export function nextManeuver(steps: RouteStep[], track: Track, snap: Snap): Upcoming | null {
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!
    const at = step.wayPoints[0]
    // Départ et « tout droit » : rien à annoncer (comme un GPS, on ne parle qu'aux virages).
    if (step.type === 11 || step.type === 6) continue
    if (track.cum[at] === undefined || track.cum[at]! <= snap.along + 1) continue
    const next = steps.slice(i + 1).find((s) => s.type !== 6 && s.type !== 11) ?? null
    const distance = track.cum[at]! - snap.along
    const then = next && track.cum[next.wayPoints[0]]! - track.cum[at]! < 60 ? next : null
    return { step, distance, then, index: i }
  }
  return null
}

// ------------------------------------------------------------------ Textes
const VERB: Record<number, string> = {
  0: 'Tourne à gauche',
  1: 'Tourne à droite',
  2: 'Tourne franchement à gauche',
  3: 'Tourne franchement à droite',
  4: 'Légèrement à gauche',
  5: 'Légèrement à droite',
  6: 'Continue tout droit',
  7: 'Au rond-point',
  8: 'Sors du rond-point',
  9: 'Fais demi-tour',
  10: 'Tu arrives',
  11: 'C’est parti',
  12: 'Reste à gauche',
  13: 'Reste à droite',
}

/** « Tourne à gauche sur Rue de Rivoli », « Au rond-point, prends la 2e sortie ». */
export function maneuverText(step: RouteStep, destination = 'à destination'): string {
  if (step.type === 10) return `Tu arrives ${destination}`
  if (step.type === 7) {
    const exit = step.exit ? `, prends la ${step.exit === 1 ? '1re' : `${step.exit}e`} sortie` : ''
    return `Au rond-point${exit}${step.name ? ` vers ${step.name}` : ''}`
  }
  const verb = VERB[step.type] ?? 'Continue'
  return step.name ? `${verb} sur ${step.name}` : verb
}

/** Version courte pour « Puis… ». */
export function shortManeuver(step: RouteStep): string {
  if (step.type === 10) return 'l’arrivée'
  if (step.type === 7) return 'le rond-point'
  return (VERB[step.type] ?? 'continue').replace(/^Tourne /, '').replace(/^Continue /, '').toLowerCase()
}

/** « 120 m », « 1,2 km » (arrondi façon GPS). */
export function navDistance(m: number): string {
  if (m >= 1000) return `${(m / 1000).toFixed(1).replace('.', ',')} km`
  if (m >= 100) return `${Math.round(m / 50) * 50} m`
  return `${Math.max(5, Math.round(m / 10) * 10)} m`
}

/** « Dans 100 mètres » pour la voix. */
export function spokenDistance(m: number): string {
  if (m >= 1000) return `Dans ${(m / 1000).toFixed(1).replace('.', ',')} kilomètres`
  return `Dans ${navDistance(m).replace(' m', ' mètres')}`
}

/** Seuils d'annonce vocale (m) selon le mode : loin, près, maintenant. */
export function announceThresholds(mode: RoutedMode): [number, number, number] {
  if (mode === 'car') return [500, 150, 40]
  if (mode === 'bike') return [200, 60, 15]
  return [120, 35, 10]
}

/** Portée de recherche devant moi (m) entre deux mesures, selon le mode et la précision. */
export function snapAhead(mode: RoutedMode, accuracy: number): number {
  const base = mode === 'car' ? 300 : mode === 'bike' ? 150 : 80
  return base + Math.min(accuracy, 60) * 2
}

/** Écart entre deux caps (0 à 180°). */
export function angleBetween(a: number, b: number): number {
  const d = Math.abs((((a - b) % 360) + 360) % 360)
  return d > 180 ? 360 - d : d
}

/** Écart au-delà duquel on est hors itinéraire. */
export function offRouteLimit(mode: RoutedMode, accuracy: number): number {
  const base = mode === 'car' ? 50 : mode === 'bike' ? 35 : 25
  return Math.max(base, accuracy * 1.5)
}

/** Zoom de la caméra selon la vitesse (m/s) : plus on va vite, plus on voit loin. */
export function zoomForSpeed(speed: number | null, mode: RoutedMode): number {
  const s = speed ?? (mode === 'car' ? 10 : mode === 'bike' ? 4 : 1.3)
  if (s > 22) return 14.8
  if (s > 12) return 15.6
  if (s > 6) return 16.3
  if (s > 2.5) return 16.8
  return 17.2
}

/**
 * Ce qu'il reste à parcourir : de ma position (calée sur la rue) jusqu'à l'arrivée.
 * La partie déjà faite disparaît de la carte, comme sur les GPS.
 */
export function remainingLine(line: [number, number][], snap: Snap): [number, number][] {
  return [[snap.point.lng, snap.point.lat], ...line.slice(snap.segment + 1)]
}

/** Itinéraire affiché pendant le guidage : seulement la partie à venir quand je suis dessus. */
export function visibleRoute(geometry: [number, number][][], snap: Snap | null, onRoute: boolean): [number, number][][] {
  const first = geometry[0]
  if (!snap || !onRoute || !first || first.length < 2) return geometry
  return [remainingLine(first, snap), ...geometry.slice(1)]
}

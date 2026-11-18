// Transports en commun : pictogrammes, arrêts à montrer sur la carte, couleurs des tronçons.
// Partagé par la feuille de route (TransitPlanView), la carte et le guidage jusqu'à l'arrêt.
import type { RideLeg, TransitLine, TransitPlan } from './route'

export type TransitKind = 'bus' | 'metro' | 'rer' | 'train' | 'tram' | 'walk' | 'wait' | 'flag'

export function kindOf(line: TransitLine): TransitKind {
  const m = `${line.mode} ${line.label}`.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  if (/\bmetro\b/.test(m)) return 'metro'
  if (/\brer\b/.test(m)) return 'rer'
  if (/\btram/.test(m)) return 'tram'
  if (/\b(train|transilien|ter)\b/.test(m)) return 'train'
  return 'bus'
}

export const NOUN: Record<TransitKind, string> = { bus: 'bus', metro: 'métro', rer: 'RER', train: 'train', tram: 'tram', walk: '', wait: '', flag: '' }

/** Petits véhicules dessinés (face avant), lisibles même sans lire le texte. */
export const PICTO: Record<TransitKind, string> = {
  bus: '<rect x="5" y="3" width="14" height="15" rx="3"/><path d="M5 11h14M8 6h8"/><circle cx="8.5" cy="14.5" r="1"/><circle cx="15.5" cy="14.5" r="1"/><path d="M7 18v2M17 18v2"/>',
  metro: '<rect x="5" y="3" width="14" height="15" rx="5"/><path d="M8 9h8"/><circle cx="9" cy="13.5" r="1"/><circle cx="15" cy="13.5" r="1"/><path d="M8 18l-2 3M16 18l2 3"/>',
  rer: '<rect x="4" y="3" width="16" height="15" rx="4"/><path d="M4 10h16M9 3v7M15 3v7"/><circle cx="8" cy="14" r="1"/><circle cx="16" cy="14" r="1"/><path d="M7 18l-2 3M17 18l2 3"/>',
  train: '<path d="M6 18V8a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v10z"/><path d="M6 11h12"/><circle cx="9" cy="14.5" r="1"/><circle cx="15" cy="14.5" r="1"/><path d="M8 18l-2 3M16 18l2 3"/>',
  tram: '<rect x="6" y="5" width="12" height="13" rx="3"/><path d="M9 2h6M12 2v3M6 11h12"/><circle cx="9" cy="14.5" r="1"/><circle cx="15" cy="14.5" r="1"/><path d="M8 18l-2 3M16 18l2 3"/>',
  walk: '<circle cx="13" cy="4" r="2"/><path d="M10 21l2-6 3 3v4M8 12l2-4 4 1 2 4 3 1M10 8l-2 7"/>',
  wait: '<path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9"/>',
  flag: '<path d="M6 21V4"/><path d="M6 4h11l-2.5 4 2.5 4H6"/>',
}

/** « RER A » → « A », « Bus 258 » → « 258 ». */
export const lineCode = (line: TransitLine) => line.label.replace(/^(Bus|Train|RER|Métro|Metro|Tram)\s+/i, '')

/** « entrance » : l'entrée de la station à prendre pour rejoindre le quai (métro, RER, train). */
export type StopRole = 'board' | 'alight' | 'transfer' | 'entrance'

/** Un arrêt à montrer sur la carte : où monter, où changer, où descendre. */
export type TransitStop = {
  lat: number
  lng: number
  role: StopRole
  name: string
  /** La ligne à prendre ici (montée, correspondance) ou celle qu'on quitte (descente). */
  line: TransitLine
  direction: string
}

const near = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  Math.abs(a.lat - b.lat) < 0.0015 && Math.abs(a.lng - b.lng) < 0.0022 // ≈ 150 m

/**
 * Les arrêts du trajet, dans l'ordre : montée, correspondances (descente + nouvelle montée
 * au même endroit = un seul repère « Change ici »), descente finale.
 */
export function transitStops(plan: TransitPlan): TransitStop[] {
  const rides = plan.legs.filter((l): l is RideLeg => l.kind === 'ride')
  const stops: TransitStop[] = []
  rides.forEach((ride, i) => {
    const from = ride.from.coord
    const prev = stops[stops.length - 1]
    if (from) {
      // Correspondance : la descente précédente devient « Change ici » si on remonte tout près.
      if (prev && prev.role === 'alight' && near(prev, from)) stops.pop()
      stops.push({ ...from, role: i === 0 ? 'board' : 'transfer', name: ride.from.name, line: ride.line, direction: ride.direction })
    }
    const to = ride.to.coord
    if (to) stops.push({ ...to, role: 'alight', name: ride.to.name, line: ride.line, direction: ride.direction })
  })
  // La dernière descente garde « Descends ici » ; les descentes intermédiaires loin d'une montée aussi.
  return stops
}

/** Couleur de chaque tronçon du tracé (même ordre que route.geometry) : ligne de transport, ou marche. */
export function segmentStyles(plan: TransitPlan, count: number): { color: string | null; walk: boolean }[] {
  const styles = Array.from({ length: count }, () => ({ color: null as string | null, walk: true }))
  for (const leg of plan.legs) {
    if (leg.kind === 'ride' && leg.geometry !== null && styles[leg.geometry]) styles[leg.geometry] = { color: leg.line.color ?? '#FF5A1F', walk: false }
  }
  return styles
}

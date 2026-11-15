// Statistiques personnelles (aucune position) : retrouvailles, distance guidée, visites.
import { unwrap } from './api'
import type { PlaceVisitRow, UserStatsRow } from './database.types'
import { cachedQuery, invalidateQueries } from './queryCache'
import { supabase } from './supabase'

export type MyStats = Omit<UserStatsRow, 'user_id' | 'updated_at'>

export const EMPTY_STATS: MyStats = { found_total: 0, found_fast: 0, best_found_seconds: null, guided_meters: 0, guided_trips: 0 }

export async function fetchMyStats(userId: string): Promise<MyStats> {
  return cachedQuery(`stats:${userId}`, async () => {
    const row = unwrap(await supabase.from('user_stats').select('*').eq('user_id', userId).maybeSingle())
    return row ?? EMPTY_STATS
  })
}

/** Dates de mes visites (les plus récentes d'abord). */
export async function fetchMyVisits(): Promise<Pick<PlaceVisitRow, 'place_id' | 'visited_at'>[]> {
  return cachedQuery('visits', async () =>
    unwrap(await supabase.from('place_visits').select('place_id, visited_at').order('visited_at', { ascending: false }).limit(1000)),
  )
}

/** Ajoute un trajet guidé (rien en dessous de 30 m). */
export async function addGuidedTrip(meters: number): Promise<void> {
  if (meters < 30) return
  await supabase.rpc('add_guided_trip', { p_meters: Math.round(meters) })
  invalidateQueries('stats')
}

/** Jours d'affilée avec au moins une visite, jusqu'à aujourd'hui ou hier. */
export function visitStreak(visits: { visited_at: string }[], now = new Date()): number {
  const days = new Set(visits.map((v) => new Date(v.visited_at).toDateString()))
  const day = new Date(now)
  if (!days.has(day.toDateString())) day.setDate(day.getDate() - 1)
  let streak = 0
  while (days.has(day.toDateString())) {
    streak++
    day.setDate(day.getDate() - 1)
  }
  return streak
}

/** Plus longue série de jours consécutifs avec une visite. */
export function bestStreak(visits: { visited_at: string }[]): number {
  const days = [...new Set(visits.map((v) => new Date(new Date(v.visited_at).toDateString()).getTime()))].sort((a, b) => a - b)
  let best = 0
  let run = 0
  for (let i = 0; i < days.length; i++) {
    run = i > 0 && Math.round((days[i]! - days[i - 1]!) / 86_400_000) === 1 ? run + 1 : 1
    best = Math.max(best, run)
  }
  return best
}

/** « 2 min 40 », « 45 s ». */
export function formatSeconds(seconds: number): string {
  if (seconds < 60) return `${seconds} s`
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return s ? `${m} min ${String(s).padStart(2, '0')}` : `${m} min`
}

/** Comparaison amusante pour une distance : tours Eiffel, terrains de foot, marathons. */
export function distanceFunFact(meters: number): string | null {
  if (meters < 200) return null
  if (meters < 5000) return `≈ ${Math.round(meters / 105)} terrains de foot`
  if (meters < 42_195) return `≈ ${Math.round(meters / 330)} fois la hauteur de la tour Eiffel`
  return `≈ ${(meters / 42_195).toFixed(1).replace('.', ',')} marathons`
}

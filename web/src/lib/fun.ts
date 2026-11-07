// Côté ludique de « Mes lieux » : niveaux des lieux et badges à collectionner.
// Tout est calculé dans l'appli à partir des données existantes (rien de plus n'est enregistré).
import { distanceMeters } from './geo'
import type { Place } from './places'
import { bestStreak, type MyStats } from './stats'

// ------------------------------------------------------------------ Niveaux d'un lieu
export type LevelKey = 'plante' | 'decouvert' | 'habitue' | 'chezmoi'

export type Level = {
  key: LevelKey
  label: string
  /** Visites nécessaires pour ce niveau. */
  from: number
  /** Prochain niveau, s'il existe. */
  next: { label: string; at: number } | null
  /** Avancement vers le prochain niveau (0 à 1). */
  progress: number
}

const LEVELS: { key: LevelKey; label: string; from: number }[] = [
  { key: 'plante', label: 'Planté', from: 0 },
  { key: 'decouvert', label: 'Découvert', from: 1 },
  { key: 'habitue', label: 'Habitué', from: 5 },
  { key: 'chezmoi', label: 'Chez moi', from: 20 },
]

export function placeLevel(visits: number): Level {
  let i = 0
  while (i + 1 < LEVELS.length && visits >= LEVELS[i + 1]!.from) i++
  const current = LEVELS[i]!
  const next = LEVELS[i + 1] ?? null
  return {
    key: current.key,
    label: current.label,
    from: current.from,
    next: next ? { label: next.label, at: next.from } : null,
    progress: next ? (visits - current.from) / (next.from - current.from) : 1,
  }
}

/** « Encore 3 visites pour devenir Habitué » */
export function levelHint(visits: number): string {
  const level = placeLevel(visits)
  if (!level.next) return 'Niveau maximum : c’est ton QG !'
  const left = level.next.at - visits
  return `Encore ${left} visite${left > 1 ? 's' : ''} pour devenir ${level.next.label}`
}

/** Ornement du fanion selon le niveau. */
export function levelTopper(visits: number): 'star' | 'crown' | null {
  const key = placeLevel(visits).key
  return key === 'chezmoi' ? 'crown' : key === 'habitue' ? 'star' : null
}

// ------------------------------------------------------------------ Badges
export type BadgeGroup = 'lieux' | 'retrouvailles' | 'aventures'

export const BADGE_GROUPS: { id: BadgeGroup; title: string }[] = [
  { id: 'retrouvailles', title: 'Retrouvailles' },
  { id: 'lieux', title: 'Mes lieux' },
  { id: 'aventures', title: 'Aventures' },
]

export type BadgeStats = {
  places: Place[]
  /** Lieux que j'ai partagés avec au moins un ami. */
  sharedCount: number
  /** Lieux que mes amis m'ont partagés. */
  receivedCount: number
  /** Compteurs gardés en base (retrouvailles, distance guidée). */
  stats: MyStats
  /** Retrouvailles avec chacun de mes potes (compteurs visibles). */
  friendFound: number[]
  /** Dates de mes visites. */
  visits: { visited_at: string }[]
}

export type Badge = {
  id: string
  group: BadgeGroup
  title: string
  description: string
  /** Couleur du médaillon une fois gagné. */
  color: string
  /** Glyphe affiché dans le médaillon (texte court). */
  glyph: string
  unlocked: boolean
  /** Avancement (ex. 3 / 10). */
  progress: { value: number; goal: number }
}

const maxSpread = (places: Place[]) => {
  let max = 0
  for (let i = 0; i < places.length; i++)
    for (let j = i + 1; j < places.length; j++) max = Math.max(max, distanceMeters(places[i]!, places[j]!))
  return max
}

export function computeBadges(s: BadgeStats): Badge[] {
  const n = s.places.length
  const photos = s.places.filter((p) => p.photo_public_id).length
  const maxVisits = s.places.reduce((m, p) => Math.max(m, p.visits_count), 0)
  const colors = new Set(s.places.map((p) => p.color)).size
  const icons = new Set(s.places.map((p) => p.icon)).size
  const hours = s.visits.map((v) => new Date(v.visited_at).getHours())
  const spreadKm = n > 1 ? maxSpread(s.places) / 1000 : 0
  const friendsFound = s.friendFound.filter((c) => c > 0).length
  const bestFriend = s.friendFound.reduce((m, c) => Math.max(m, c), 0)
  const guidedKm = Math.floor(s.stats.guided_meters / 1000)

  const make = (group: BadgeGroup, id: string, title: string, description: string, color: string, glyph: string, value: number, goal: number): Badge => ({
    id,
    group,
    title,
    description,
    color,
    glyph,
    unlocked: value >= goal,
    progress: { value: Math.min(value, goal), goal },
  })

  return [
    // Retrouvailles
    make('retrouvailles', 'first-found', 'Premières retrouvailles', 'Retrouve un pote pour la première fois', '#FF5A1F', '⚑', s.stats.found_total, 1),
    make('retrouvailles', 'lightning', 'Éclair', 'Retrouvez-vous moins de 5 min après l’acceptation', '#F2C94C', 'ϟ', s.stats.found_fast, 1),
    make('retrouvailles', 'reunited', 'Toujours ensemble', 'Retrouve tes potes 10 fois', '#3EE0B0', '10', s.stats.found_total, 10),
    make('retrouvailles', 'family', 'Grande famille', 'Retrouve 5 potes différents', '#8FB8FF', '5', friendsFound, 5),
    make('retrouvailles', 'inseparable', 'Inséparables', 'Retrouve le même pote 10 fois', '#FFAFB9', '∞', bestFriend, 10),
    // Mes lieux
    make('lieux', 'first-flag', 'Premier fanion', 'Plante ton tout premier fanion', '#FF5A1F', '1', n, 1),
    make('lieux', 'collector', 'Collectionneur', 'Plante 10 fanions', '#F2C94C', '10', n, 10),
    make('lieux', 'explorer', 'Grand explorateur', 'Plante 50 fanions', '#8FB8FF', '50', n, 50),
    make('lieux', 'regular', 'Habitué', 'Reviens 5 fois au même endroit', '#3EE0B0', '★', maxVisits, 5),
    make('lieux', 'hq', 'Quartier général', 'Reviens 20 fois au même endroit', '#FFAFB9', '♛', maxVisits, 20),
    make('lieux', 'photographer', 'Photographe', 'Ajoute une photo à 5 lieux', '#F7F2EA', '◉', photos, 5),
    make('lieux', 'rainbow', 'Arc-en-ciel', 'Utilise les 6 couleurs de fanion', '#FF5A1F', '◐', colors, 6),
    make('lieux', 'all-icons', 'Touche-à-tout', 'Utilise les 10 icônes', '#8FB8FF', '✦', icons, 10),
    make('lieux', 'generous', 'Partageur', 'Partage un lieu avec un ami', '#F2C94C', '♥', s.sharedCount, 1),
    make('lieux', 'trusted', 'Pote de confiance', 'Reçois un lieu de la part d’un ami', '#FFAFB9', '✉', s.receivedCount, 1),
    // Aventures
    make('aventures', 'walker', 'Bon pied', 'Parcours 10 km avec le guidage', '#3EE0B0', '⇡', guidedKm, 10),
    make('aventures', 'globetrotter', 'Globe-trotteur', 'Deux fanions à plus de 100 km l’un de l’autre', '#8FB8FF', '✈', Math.floor(spreadKm), 100),
    make('aventures', 'faithful', 'Fidèle', 'Retourne à un de tes lieux 7 jours d’affilée', '#FF5A1F', '7', bestStreak(s.visits), 7),
    make('aventures', 'early-bird', 'Lève-tôt', 'Retourne à un lieu avant 8 h', '#F2C94C', '☀', hours.some((h) => h < 8) ? 1 : 0, 1),
    make('aventures', 'night-owl', 'Oiseau de nuit', 'Retourne à un lieu après 23 h', '#8FB8FF', '☾', hours.some((h) => h >= 23) ? 1 : 0, 1),
  ]
}

// ------------------------------------------------------------------ Mémoire locale (badges déjà fêtés, lieux partagés déjà vus)
const read = (key: string): string[] => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '[]') as string[]
  } catch {
    return []
  }
}
const write = (key: string, ids: string[]) => {
  try {
    localStorage.setItem(key, JSON.stringify(ids))
  } catch {
    // stockage indisponible (navigation privée) : on refêtera, ce n'est pas grave
  }
}

export const seenBadges = (userId: string) => read(`findly:badges:${userId}`)
export const markBadgesSeen = (userId: string, ids: string[]) => write(`findly:badges:${userId}`, [...new Set([...seenBadges(userId), ...ids])])
/** null : aucun badge jamais enregistré sur cet appareil (première fois : on ne fête pas tout d'un coup). */
export const badgesInitialized = (userId: string) => {
  try {
    return localStorage.getItem(`findly:badges:${userId}`) !== null
  } catch {
    return true
  }
}

export const seenShared = (userId: string) => read(`findly:shared-seen:${userId}`)
export const markSharedSeen = (userId: string, ids: string[]) => write(`findly:shared-seen:${userId}`, [...new Set([...seenShared(userId), ...ids])])

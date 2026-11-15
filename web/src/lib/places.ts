// « Mes lieux » : constantes et accès aux données (RLS : je ne lis que mes lieux
// et ceux qu'un ami m'a partagés ; je ne modifie que les miens).
import { cachedQuery, invalidateQueries } from './queryCache'
import { FunctionsHttpError, type PostgrestError } from '@supabase/supabase-js'
import { ApiError, unwrap } from './api'
import type { PlaceIconName, PlaceInsert, PlaceRow, PlaceUpdate, ProfileRow } from './database.types'
import { supabase } from './supabase'

export type Place = PlaceRow
export type { PlaceIconName }

export const PLACE_ICONS: { name: PlaceIconName; label: string }[] = [
  { name: 'flag', label: 'Fanion' },
  { name: 'home', label: 'Maison' },
  { name: 'food', label: 'Resto' },
  { name: 'coffee', label: 'Café' },
  { name: 'park', label: 'Parc' },
  { name: 'shop', label: 'Boutique' },
  { name: 'heart', label: 'Coup de cœur' },
  { name: 'star', label: 'Spécial' },
  { name: 'work', label: 'Travail' },
  { name: 'sport', label: 'Sport' },
]

/** Palette Findly (même liste que la contrainte places_color). */
export const PLACE_COLORS: { hex: string; label: string }[] = [
  { hex: '#FF5A1F', label: 'Orange' },
  { hex: '#3EE0B0', label: 'Menthe' },
  { hex: '#F2C94C', label: 'Jaune' },
  { hex: '#8FB8FF', label: 'Bleu doux' },
  { hex: '#FFAFB9', label: 'Rose' },
  { hex: '#F7F2EA', label: 'Crème' },
]

export const PLACE_NAME_MAX = 40
export const PLACE_NOTE_MAX = 200
export const PLACES_LIMIT = 200

/** Au-delà, la position est jugée approximative : on invite à déplacer le fanion. */
export const APPROXIMATE_ACCURACY_M = 25

const COLUMNS = 'id, user_id, name, note, icon, color, lat, lng, accuracy_m, photo_public_id, visits_count, created_at, last_visited_at'

// ------------------------------------------------------------------ Copie locale (hors connexion)
const cacheKey = (userId: string) => `findly:places:${userId}`

/** Garde mes lieux sur l'appareil : carnet, fiches et guidage restent utilisables sans réseau. */
export function rememberPlaces(userId: string, places: Place[]) {
  try {
    localStorage.setItem(cacheKey(userId), JSON.stringify(places))
  } catch {
    // stockage plein ou indisponible
  }
}

export function cachedPlaces(userId: string): Place[] | null {
  try {
    return JSON.parse(localStorage.getItem(cacheKey(userId)) ?? 'null') as Place[] | null
  } catch {
    return null
  }
}

function findCachedPlace(id: string): Place | null {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key?.startsWith('findly:places:')) continue
      const hit = (JSON.parse(localStorage.getItem(key) ?? '[]') as Place[]).find((p) => p.id === id)
      if (hit) return hit
    }
  } catch {
    // ignoré
  }
  return null
}

/** Mes lieux, du plus récent au plus ancien. */
export async function listMyPlaces(userId: string): Promise<Place[]> {
  return cachedQuery(`places:${userId}`, async () =>
    unwrap(await supabase.from('places').select(COLUMNS).eq('user_id', userId).order('created_at', { ascending: false })),
  )
}

/** Tout ce qui dépend de mes lieux (liste, partages, badges, statistiques). */
function placesChanged() {
  invalidateQueries('places', 'shares', 'sharedWithMe', 'stats', 'visits')
}

/** Un lieu (le mien ou partagé avec moi) ; null s'il n'existe pas ou n'est plus accessible. Hors connexion : la copie locale. */
export async function getPlace(id: string): Promise<Place | null> {
  try {
    return unwrap(await supabase.from('places').select(COLUMNS).eq('id', id).maybeSingle())
  } catch (err) {
    if (!navigator.onLine || (err instanceof Error && /fetch|network/i.test(err.message))) {
      const cached = findCachedPlace(id)
      if (cached) return cached
    }
    throw err
  }
}

export async function createPlace(place: PlaceInsert): Promise<Place> {
  try {
    return unwrap(await supabase.from('places').insert(place).select(COLUMNS).single())
  } finally {
    placesChanged()
  }
}

export async function updatePlace(id: string, patch: PlaceUpdate): Promise<Place> {
  try {
    return unwrap(await supabase.from('places').update(patch).eq('id', id).select(COLUMNS).single())
  } finally {
    placesChanged()
  }
}

export async function deletePlace(id: string): Promise<void> {
  try {
    unwrap(await supabase.from('places').delete().eq('id', id))
  } finally {
    placesChanged()
  }
}

export async function deleteAllMyPlaces(userId: string): Promise<void> {
  try {
    unwrap(await supabase.from('places').delete().eq('user_id', userId))
  } finally {
    placesChanged()
  }
}

/** +1 visite (au plus une fois par heure) ; counted = false si déjà comptée. */
export async function recordVisit(id: string): Promise<{ counted: boolean; visits_count: number }> {
  try {
    const rows = unwrap(await supabase.rpc('record_visit', { p_place_id: id }))
    return rows[0] ?? { counted: false, visits_count: 0 }
  } finally {
    placesChanged()
  }
}

/** Compteurs pour les Paramètres. */
export async function countMyPlaces(userId: string): Promise<{ places: number; photos: number }> {
  const [all, photos] = await Promise.all([
    supabase.from('places').select('id', { count: 'exact', head: true }).eq('user_id', userId),
    supabase.from('places').select('id', { count: 'exact', head: true }).eq('user_id', userId).not('photo_public_id', 'is', null),
  ])
  if (all.error) unwrap(all)
  if (photos.error) unwrap(photos)
  return { places: all.count ?? 0, photos: photos.count ?? 0 }
}

/** « Découvert le 7 nov. » (l'année seulement si ce n'est pas l'année en cours). */
export function discoveredOn(iso: string): string {
  const date = new Date(iso)
  const sameYear = date.getFullYear() === new Date().getFullYear()
  const text = date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })
  return `Découvert le ${text}`
}

export function visitsLabel(count: number): string {
  return count === 0 ? 'Pas encore revenu' : `${count} visite${count > 1 ? 's' : ''}`
}

// -----------------------------------------------------------------------------
// Partage avec des amis (dans l'appli seulement, jamais de lien public)
// -----------------------------------------------------------------------------
export type PlaceOwner = Pick<ProfileRow, 'id' | 'display_name' | 'avatar_color' | 'avatar_config' | 'onboarded'>
export type SharedPlace = { place: Place; owner: PlaceOwner | null; sharedAt: string }

const OWNER_COLUMNS = 'id, display_name, avatar_color, avatar_config, onboarded'

/** Lieux que mes amis m'ont partagés, du plus récent au plus ancien. */
export async function listSharedWithMe(userId: string): Promise<SharedPlace[]> {
  return cachedQuery(`sharedWithMe:${userId}`, () => fetchSharedWithMe(userId))
}

async function fetchSharedWithMe(userId: string): Promise<SharedPlace[]> {
  const shares = unwrap(
    await supabase.from('place_shares').select('place_id, created_at').eq('shared_with', userId).order('created_at', { ascending: false }),
  )
  if (shares.length === 0) return []
  const places = unwrap(await supabase.from('places').select(COLUMNS).in('id', shares.map((s) => s.place_id)))
  const ownerIds = [...new Set(places.map((p) => p.user_id))]
  const owners = ownerIds.length ? unwrap(await supabase.from('profiles').select(OWNER_COLUMNS).in('id', ownerIds)) : []
  const byId = new Map(places.map((p) => [p.id, p]))
  return shares
    .map((s) => {
      const place = byId.get(s.place_id)
      if (!place) return null
      return { place, owner: owners.find((o) => o.id === place.user_id) ?? null, sharedAt: s.created_at }
    })
    .filter((x): x is SharedPlace => x !== null)
}

/** Le propriétaire d'un lieu partagé avec moi. */
export async function getPlaceOwner(ownerId: string): Promise<PlaceOwner | null> {
  return unwrap(await supabase.from('profiles').select(OWNER_COLUMNS).eq('id', ownerId).maybeSingle())
}

/** Amis avec qui j'ai partagé ce lieu (ids). */
export async function listShares(placeId: string): Promise<string[]> {
  return unwrap(await supabase.from('place_shares').select('shared_with').eq('place_id', placeId)).map((s) => s.shared_with)
}

/** Tous les partages visibles (les miens et ceux reçus), pour les badges. */
export async function listAllShares(): Promise<{ place_id: string; shared_with: string }[]> {
  return cachedQuery('shares', async () => unwrap(await supabase.from('place_shares').select('place_id, shared_with')))
}

export async function sharePlace(placeId: string, friendIds: string[]): Promise<void> {
  if (friendIds.length === 0) return
  try {
    unwrap(await supabase.from('place_shares').insert(friendIds.map((id) => ({ place_id: placeId, shared_with: id }))))
  } finally {
    placesChanged()
  }
}

export async function unsharePlace(placeId: string, friendId: string): Promise<void> {
  try {
    unwrap(await supabase.from('place_shares').delete().eq('place_id', placeId).eq('shared_with', friendId))
  } finally {
    placesChanged()
  }
}

/** La croix : je ne veux ni y aller ni l'enregistrer. Le partage disparaît (personne n'est prévenu). */
export async function dismissSharedPlace(placeId: string, userId: string): Promise<void> {
  try {
    const removed = unwrap(await supabase.from('place_shares').delete().eq('place_id', placeId).eq('shared_with', userId).select('place_id'))
    // Rien de supprimé : refusé par la base (droit absent) ; on ne fait pas semblant.
    if (removed.length === 0) throw new Error('dismiss_refused')
  } finally {
    placesChanged()
  }
}

/**
 * « Enregistrer dans mon carnet » : la base crée une copie qui m'appartient (la photo est copiée par le serveur)
 * et retire le partage, en une fois. Renvoie l'id de ma copie.
 * Une seconde fois : erreur place_not_found (déjà enregistré).
 */
export async function saveSharedPlace(placeId: string): Promise<string> {
  try {
    // Avec la photo de l'ami : le serveur copie la photo dans mon carnet.
    const { data, error } = await supabase.functions.invoke<{ placeId: string; photo: boolean }>('place-photo', {
      body: { action: 'save-shared', placeId },
    })
    if (!error && data?.placeId) return data.placeId
    if (error instanceof FunctionsHttpError && error.context.status === 400) {
      const body = (await error.context.json().catch(() => ({}))) as { error?: string; details?: string | null }
      // Erreur métier (déjà enregistré, carnet plein…) : même forme qu'une erreur de la base.
      if (body.error && body.error !== 'invalid_request') {
        throw new ApiError({ message: body.error, details: body.details ?? '', hint: '', code: 'P0001' } as PostgrestError)
      }
    }
    // Service photo indisponible ou pas encore à jour : enregistrement sans la photo.
    return unwrap(await supabase.rpc('save_shared_place', { p_place_id: placeId }))
  } finally {
    placesChanged()
  }
}

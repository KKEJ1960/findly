// « Sortir » : événements autour de moi, invitations « Viens avec moi ».
// Ma position sert seulement à la recherche : elle n'est jamais enregistrée.
import { ApiError, unwrap } from './api'
import type { EventAtPlaceRow, EventCategory, EventInviteRow, EventNearRow, EventRow } from './database.types'
import { cachedQuery, invalidateQueries } from './queryCache'
import { supabase } from './supabase'

export type { EventAtPlaceRow, EventCategory, EventInviteRow, EventNearRow, EventRow }

// ------------------------------------------------------------------ Catégories
/** Un mot, comme sur une affiche (et une couleur de la palette des fanions). */
export const CATEGORIES: { id: EventCategory; label: string; color: string }[] = [
  { id: 'music', label: 'Concert', color: '#8FB8FF' },
  { id: 'party', label: 'Fête', color: '#FFAFB9' },
  { id: 'food', label: 'À table', color: '#F2C94C' },
  { id: 'market', label: 'Marché', color: '#F2C94C' },
  { id: 'culture', label: 'Scène & expo', color: '#FF5A1F' },
  { id: 'sport', label: 'Sport', color: '#3EE0B0' },
  { id: 'family', label: 'En famille', color: '#FFAFB9' },
  { id: 'nature', label: 'Plein air', color: '#3EE0B0' },
  { id: 'other', label: 'Sortie', color: '#F7F2EA' },
]

const OTHER = CATEGORIES[CATEGORIES.length - 1]!
export const categoryOf = (id: EventCategory) => CATEGORIES.find((c) => c.id === id) ?? OTHER

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

// ------------------------------------------------------------------ Lectures
/** La fonctionnalité n'est pas encore installée sur le serveur (migration absente). */
export function isNotReady(err: unknown): boolean {
  if (!(err instanceof ApiError)) return false
  const code = err.postgrestError.code
  return code === 'PGRST202' || code === 'PGRST205' || code === '42883' || code === '42P01'
}

type NearOptions = { lat: number; lng: number; radiusM?: number; from?: Date; to?: Date; limit?: number }

/** Événements autour d'un point (arrondi à ~100 m pour la mémoire partagée). */
export function eventsNear(opts: NearOptions): Promise<EventNearRow[]> {
  const from = opts.from ?? new Date()
  const to = opts.to ?? new Date(Date.now() + 7 * 86_400_000)
  // Clé stable quelques minutes (« maintenant » avance sans changer la clé).
  const slot = (d: Date) => Math.floor(d.getTime() / 300_000)
  const key = `events:${opts.lat.toFixed(3)},${opts.lng.toFixed(3)}:${opts.radiusM ?? 5000}:${slot(from)}:${slot(to)}:${opts.limit ?? 60}`
  return cachedQuery(
    key,
    async () =>
      unwrap(
        await supabase.rpc('events_near', {
          p_lat: opts.lat,
          p_lng: opts.lng,
          p_radius_m: opts.radiusM ?? 5000,
          p_from: from.toISOString(),
          p_to: to.toISOString(),
          p_limit: opts.limit ?? 60,
        }),
      ) ?? [],
    120_000,
  )
}

// ------------------------------------------------------------------ Mes sorties prévues
export type PlannedOuting = { event: EventRow; addedAt: string }

/** Mes sorties prévues pas encore terminées, de la plus proche dans le temps à la plus lointaine. */
export function listMyPlans(userId: string): Promise<PlannedOuting[]> {
  return cachedQuery(`plans:${userId}`, async () => {
    const plans = unwrap(await supabase.from('event_plans').select('event_id, created_at').eq('user_id', userId)) ?? []
    if (plans.length === 0) return []
    const events =
      unwrap(
        await supabase
          .from('events')
          .select('*')
          .in('id', plans.map((p) => p.event_id))
          .gt('ends_at', new Date().toISOString())
          .neq('status', 6),
      ) ?? []
    const added = new Map(plans.map((p) => [p.event_id, p.created_at]))
    return events
      .map((event) => ({ event, addedAt: added.get(event.id) ?? event.starts_at }))
      .sort((a, b) => a.event.starts_at.localeCompare(b.event.starts_at))
  })
}

export async function addPlan(userId: string, eventId: string): Promise<void> {
  const { error } = await supabase.from('event_plans').insert({ user_id: userId, event_id: eventId })
  // Déjà dans mes sorties : rien à faire.
  if (error && error.code !== '23505') throw new ApiError(error)
  invalidateQueries('plans')
}

export async function removePlan(userId: string, eventId: string): Promise<void> {
  unwrap(await supabase.from('event_plans').delete().eq('user_id', userId).eq('event_id', eventId))
  invalidateQueries('plans')
}

/** Ce qui se passe à côté de mes fanions (14 jours), le fanion le plus proche pour chacun. */
export function eventsAtMyPlaces(days = 14): Promise<EventAtPlaceRow[]> {
  const to = new Date(Date.now() + days * 86_400_000)
  return cachedQuery(
    `places:events:${days}:${Math.floor(Date.now() / 300_000)}`,
    async () => unwrap(await supabase.rpc('events_at_my_places', { p_to: to.toISOString(), p_limit: 60 })) ?? [],
    120_000,
  )
}

export function getEvent(id: string): Promise<EventRow | null> {
  return cachedQuery(`event:${id}`, async () => unwrap(await supabase.from('events').select('*').eq('id', id).maybeSingle()), 120_000)
}

/** Invitations liées à un événement (envoyées ou reçues). */
export function listEventInvites(eventId: string): Promise<EventInviteRow[]> {
  return cachedQuery(`eventInvites:${eventId}`, async () =>
    unwrap(await supabase.from('event_invites').select('*').eq('event_id', eventId).order('created_at', { ascending: false })),
  )
}

/** Invitations reçues en attente, avec leur événement (pas encore terminé). */
export function listPendingInvites(userId: string): Promise<{ invite: EventInviteRow; event: EventRow }[]> {
  return cachedQuery(`eventInvites:pending:${userId}`, async () => {
    const invites = unwrap(
      await supabase.from('event_invites').select('*').eq('to_id', userId).eq('status', 'pending').order('created_at', { ascending: false }).limit(20),
    )
    if (invites.length === 0) return []
    const events = unwrap(
      await supabase
        .from('events')
        .select('*')
        .in(
          'id',
          invites.map((i) => i.event_id),
        )
        .gt('ends_at', new Date().toISOString()),
    )
    const byId = new Map(events.map((e) => [e.id, e]))
    return invites.flatMap((invite) => {
      const event = byId.get(invite.event_id)
      return event ? [{ invite, event }] : []
    })
  })
}

// ------------------------------------------------------------------ Actions
export async function inviteToEvent(eventId: string, friendIds: string[]): Promise<number> {
  try {
    return unwrap(await supabase.rpc('invite_to_event', { p_event_id: eventId, p_friend_ids: friendIds }))
  } finally {
    invalidateQueries('eventInvites')
  }
}

export async function respondEventInvite(inviteId: string, going: boolean): Promise<EventInviteRow> {
  try {
    return unwrap(await supabase.rpc('respond_event_invite', { p_invite_id: inviteId, p_going: going }))
  } finally {
    invalidateQueries('eventInvites')
  }
}

// ------------------------------------------------------------------ Affichage
export const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })

/** Talon du billet : « SAM. » « 21 » « NOV. ». */
export function dateParts(iso: string): { weekday: string; day: string; month: string } {
  const d = new Date(iso)
  return {
    weekday: d.toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', ''),
    day: String(d.getDate()),
    month: d.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', ''),
  }
}

export type DayKey = 'live' | 'today' | 'tonight' | 'tomorrow' | 'later'

/** Où ranger l'événement dans le journal, et comment le dire. */
export function dayOf(event: Pick<EventRow, 'starts_at' | 'ends_at'>, now = new Date()): { key: DayKey; heading: string; label: string } {
  const start = new Date(event.starts_at)
  const end = new Date(event.ends_at)
  if (start <= now && end > now) return { key: 'live', heading: 'En ce moment', label: `En ce moment · jusqu’à ${timeOf(event.ends_at)}` }
  const day = startOfDay(start).getTime()
  if (day === startOfDay(now).getTime()) {
    return start.getHours() >= 18
      ? { key: 'tonight', heading: 'Ce soir', label: `Ce soir · ${timeOf(event.starts_at)}` }
      : { key: 'today', heading: 'Aujourd’hui', label: `Aujourd’hui · ${timeOf(event.starts_at)}` }
  }
  if (day === addDays(startOfDay(now), 1).getTime()) return { key: 'tomorrow', heading: 'Demain', label: `Demain · ${timeOf(event.starts_at)}` }
  const heading = start.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
  return { key: 'later', heading: heading.charAt(0).toUpperCase() + heading.slice(1), label: `${heading} · ${timeOf(event.starts_at)}` }
}

/** Compatibilité : libellé court. */
export function whenLabel(event: Pick<EventRow, 'starts_at' | 'ends_at'>, now = new Date()): { label: string; live: boolean } {
  const d = dayOf(event, now)
  return { label: d.label, live: d.key === 'live' }
}

export const isCancelled = (e: Pick<EventRow, 'status'>) => e.status === 6
export const statusNote = (e: Pick<EventRow, 'status'>): string | null =>
  e.status === 6 ? 'Annulé' : e.status === 5 ? 'Complet' : e.status === 4 ? 'Repoussé' : e.status === 2 ? 'Nouvelle date' : null

// ------------------------------------------------------------------ Annonces (Findly Pro)
/** Annonce payée par une entreprise, encore mise en avant. */
export const isSponsored = (e: Pick<EventRow, 'sponsored_until'> & { sponsored?: boolean }) =>
  e.sponsored === true || (!!e.sponsored_until && Date.parse(e.sponsored_until) > Date.now())

const tracked = new Set<string>()

/** Statistiques de l'annonce pour l'entreprise : une vue, une ouverture… (totaux seulement, anonymes). */
export function trackSponsored(eventId: string, kind: 'view' | 'click' | 'go' | 'invite') {
  const key = `${eventId}:${kind}`
  if (tracked.has(key)) return
  tracked.add(key)
  void supabase.rpc('track_sponsored', { p_event_id: eventId, p_kind: kind }).then(
    () => {},
    () => {},
  )
}

export type ReportReason = 'fake' | 'misleading' | 'offensive' | 'cancelled' | 'other'

export const REPORT_REASONS: { id: ReportReason; label: string }[] = [
  { id: 'fake', label: 'Fausse annonce, ça n’existe pas' },
  { id: 'misleading', label: 'Infos trompeuses (prix, date, lieu)' },
  { id: 'cancelled', label: 'Annulé ou déjà passé' },
  { id: 'offensive', label: 'Contenu choquant' },
  { id: 'other', label: 'Autre chose' },
]

export async function reportEvent(eventId: string, reason: ReportReason, details?: string): Promise<void> {
  unwrap(await supabase.rpc('report_event', { p_event_id: eventId, p_reason: reason, p_details: details?.trim() || null }))
}

/** Mention de la source, obligatoire (Licence Ouverte) : organisateur + date de mise à jour. */
export function attribution(e: Pick<EventRow, 'source' | 'licensor' | 'source_updated_at'>): string {
  if (e.source === 'pro') return `Annonce de ${e.licensor ?? 'l’organisateur'}, vérifiée par Findly`
  const source = e.source === 'openagenda' ? 'OpenAgenda' : e.source === 'datatourisme' ? 'DATAtourisme' : 'l’organisateur'
  const who = e.licensor ? `${e.licensor} via ${source}` : source
  const when = e.source_updated_at ? ` · mis à jour le ${new Date(e.source_updated_at).toLocaleDateString('fr-FR')}` : ''
  return `Source : ${who}${when}`
}

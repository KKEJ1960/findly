// « Sortir » : événements autour de moi, invitations « Viens avec moi ».
// Ma position sert seulement à la recherche : elle n'est jamais enregistrée.
import { ApiError, unwrap } from './api'
import type { EventCategory, EventInviteRow, EventNearRow, EventRow } from './database.types'
import { cachedQuery, invalidateQueries } from './queryCache'
import { supabase } from './supabase'

export type { EventCategory, EventInviteRow, EventNearRow, EventRow }

// ------------------------------------------------------------------ Catégories et périodes
export const CATEGORIES: { id: EventCategory; label: string; emoji: string }[] = [
  { id: 'music', label: 'Musique', emoji: '🎵' },
  { id: 'party', label: 'Fête', emoji: '🎉' },
  { id: 'food', label: 'Manger', emoji: '🍴' },
  { id: 'market', label: 'Marchés', emoji: '🧺' },
  { id: 'culture', label: 'Culture', emoji: '🎭' },
  { id: 'sport', label: 'Sport', emoji: '⚽' },
  { id: 'family', label: 'En famille', emoji: '🧸' },
  { id: 'nature', label: 'Nature', emoji: '🌳' },
  { id: 'other', label: 'Autre', emoji: '✨' },
]

const OTHER = { id: 'other' as const, label: 'Autre', emoji: '✨' }
export const categoryOf = (id: EventCategory): { id: EventCategory; label: string; emoji: string } => CATEGORIES.find((c) => c.id === id) ?? OTHER

export type Period = 'today' | 'tomorrow' | 'weekend' | 'week'

export const PERIODS: { id: Period; label: string }[] = [
  { id: 'today', label: 'Aujourd’hui' },
  { id: 'tomorrow', label: 'Demain' },
  { id: 'weekend', label: 'Week-end' },
  { id: 'week', label: '7 jours' },
]

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

/** Bornes d'une période (heure du téléphone). Une soirée se prolonge jusqu'à 4 h du matin. */
export function periodRange(period: Period, now = new Date()): { from: Date; to: Date } {
  const today = startOfDay(now)
  const nightEnd = (day: Date) => new Date(addDays(day, 1).getTime() + 4 * 3_600_000)
  switch (period) {
    case 'today':
      return { from: now, to: nightEnd(today) }
    case 'tomorrow':
      return { from: new Date(addDays(today, 1).getTime() + 4 * 3_600_000), to: nightEnd(addDays(today, 1)) }
    case 'weekend': {
      const day = now.getDay() // 0 dimanche … 6 samedi
      const saturday = day === 6 || day === 0 ? (day === 6 ? today : addDays(today, -1)) : addDays(today, 6 - day)
      const from = day === 6 || day === 0 ? now : new Date(addDays(saturday, -1).getTime() + 18 * 3_600_000) // dès vendredi 18 h
      return { from, to: nightEnd(addDays(saturday, 1)) }
    }
    case 'week':
      return { from: now, to: addDays(today, 7) }
  }
}

// ------------------------------------------------------------------ Lectures
/** La fonctionnalité n'est pas encore installée sur le serveur (migration absente). */
export function isNotReady(err: unknown): boolean {
  if (!(err instanceof ApiError)) return false
  const code = err.postgrestError.code
  return code === 'PGRST202' || code === 'PGRST205' || code === '42883' || code === '42P01'
}

type NearOptions = { lat: number; lng: number; radiusM?: number; period?: Period; from?: Date; to?: Date; category?: EventCategory | null; limit?: number }

/** Événements autour d'un point (arrondi à ~100 m pour la mémoire partagée). */
export function eventsNear(opts: NearOptions): Promise<EventNearRow[]> {
  const range = opts.period ? periodRange(opts.period) : { from: opts.from ?? new Date(), to: opts.to ?? new Date(Date.now() + 7 * 86_400_000) }
  // Clé stable pendant quelques minutes (« maintenant » avance sans changer la clé).
  const bucket = Math.floor(range.from.getTime() / 300_000)
  const key = `events:${opts.lat.toFixed(3)},${opts.lng.toFixed(3)}:${opts.radiusM ?? 5000}:${opts.period ?? 'custom'}:${bucket}:${Math.floor(range.to.getTime() / 300_000)}:${opts.category ?? 'all'}:${opts.limit ?? 60}`
  return cachedQuery(
    key,
    async () =>
      unwrap(
        await supabase.rpc('events_near', {
          p_lat: opts.lat,
          p_lng: opts.lng,
          p_radius_m: opts.radiusM ?? 5000,
          p_from: range.from.toISOString(),
          p_to: range.to.toISOString(),
          p_category: opts.category ?? null,
          p_limit: opts.limit ?? 60,
        }),
      ) ?? [],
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
const TIME = (d: Date) => d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })

/** « En ce moment · jusqu’à 18:00 », « Ce soir · 20:30 », « Demain · 14:00 », « sam. 22 nov. · 10:00 ». */
export function whenLabel(event: Pick<EventRow, 'starts_at' | 'ends_at'>, now = new Date()): { label: string; live: boolean } {
  const start = new Date(event.starts_at)
  const end = new Date(event.ends_at)
  if (start <= now && end > now) return { label: `En ce moment · jusqu’à ${TIME(end)}`, live: true }
  const today = startOfDay(now).getTime()
  const day = startOfDay(start).getTime()
  if (day === today) return { label: `${start.getHours() >= 18 ? 'Ce soir' : 'Aujourd’hui'} · ${TIME(start)}`, live: false }
  if (day === addDays(startOfDay(now), 1).getTime()) return { label: `Demain · ${TIME(start)}`, live: false }
  return { label: `${start.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })} · ${TIME(start)}`, live: false }
}

export const isCancelled = (e: Pick<EventRow, 'status'>) => e.status === 6
export const statusNote = (e: Pick<EventRow, 'status'>): string | null =>
  e.status === 6 ? 'Annulé' : e.status === 5 ? 'Complet' : e.status === 4 ? 'Repoussé' : e.status === 2 ? 'Nouvelle date' : null

/** Mention de la source, obligatoire (Licence Ouverte) : organisateur + date de mise à jour. */
export function attribution(e: Pick<EventRow, 'source' | 'licensor' | 'source_updated_at'>): string {
  const source = e.source === 'openagenda' ? 'OpenAgenda' : e.source === 'datatourisme' ? 'DATAtourisme' : 'l’organisateur'
  const who = e.licensor ? `${e.licensor} via ${source}` : source
  const when = e.source_updated_at ? ` · mis à jour le ${new Date(e.source_updated_at).toLocaleDateString('fr-FR')}` : ''
  return `Source : ${who}${when}`
}

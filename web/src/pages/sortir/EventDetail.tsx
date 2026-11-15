import { useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router'
import { Avatar } from '../../components/Avatar'
import { EventInviteSheet } from '../../components/EventInviteSheet'
import { ChevronLeftIcon } from '../../components/icons'
import { PageSkeleton } from '../../components/PageSkeleton'
import { useMyFriends } from '../../hooks/useMyFriends'
import { useNow } from '../../hooks/useNow'
import { usePosition } from '../../hooks/usePosition'
import { ApiError } from '../../lib/api'
import type { PlaceIconName } from '../../lib/database.types'
import {
  attribution,
  categoryOf,
  getEvent,
  isCancelled,
  listEventInvites,
  respondEventInvite,
  statusNote,
  whenLabel,
  type EventCategory,
  type EventInviteRow,
  type EventRow,
} from '../../lib/events'
import { distanceMeters, formatDistance } from '../../lib/geo'
import { firstName } from '../../lib/people'
import { createPlace, listMyPlaces } from '../../lib/places'
import { useSession } from '../../session/useSession'
import search from '../search.module.css'
import ui from '../ui.module.css'
import styles from './sortir.module.css'

/** /sortir/:eventId : la fiche d'une sortie. */
export default function EventDetail() {
  const { eventId } = useParams()
  const [event, setEvent] = useState<EventRow | null | undefined>(undefined)

  useEffect(() => {
    if (!eventId) return
    getEvent(eventId)
      .then(setEvent)
      .catch(() => setEvent(null))
  }, [eventId])

  if (event === undefined) return <PageSkeleton />
  if (event === null) return <Navigate to="/sortir" replace />
  return <Detail event={event} />
}

// Fanion créé pour « Y aller » : pictogramme selon le type de sortie.
const ICONS: Record<EventCategory, PlaceIconName> = {
  music: 'star',
  party: 'star',
  food: 'food',
  market: 'shop',
  culture: 'heart',
  sport: 'sport',
  family: 'heart',
  nature: 'park',
  other: 'flag',
}

const STATUS_LABEL: Record<EventInviteRow['status'], string> = { pending: '⏳ pas encore répondu', going: '✅ vient', declined: '— pas dispo' }

function Detail({ event }: { event: EventRow }) {
  const session = useSession()
  const userId = session.user?.id ?? null
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const now = new Date(useNow(60_000))
  const { fix } = usePosition(true)
  const { friends } = useMyFriends(userId)
  const [invites, setInvites] = useState<EventInviteRow[]>([])
  const [inviteOpen, setInviteOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [imageFailed, setImageFailed] = useState(false)

  const category = categoryOf(event.category)
  const when = whenLabel(event, now)
  const note = statusNote(event)
  const distance = fix ? distanceMeters(fix, event) : null
  const people = useMemo(() => new Map((friends ?? []).map((f) => [f.id, f])), [friends])

  const loadInvites = useCallback(() => {
    listEventInvites(event.id)
      .then(setInvites)
      .catch(() => setInvites([]))
  }, [event.id])
  useEffect(loadInvites, [loadInvites])

  const sent = invites.filter((i) => i.from_id === userId)
  const invitationId = params.get('invitation')
  const received = invites.find((i) => i.to_id === userId && (i.id === invitationId || i.status === 'pending')) ?? null

  const respond = async (going: boolean) => {
    if (!received) return
    setBusy(going ? 'going' : 'declined')
    setError(null)
    try {
      await respondEventInvite(received.id, going)
      params.delete('invitation')
      setParams(params, { replace: true })
      loadInvites()
    } catch (err) {
      setError(err instanceof ApiError && err.details ? err.details : 'Réponse impossible. Réessaie.')
    } finally {
      setBusy(null)
    }
  }

  /** « Y aller » : un fanion à cet endroit (le mien s'il existe déjà), puis le guidage. */
  const go = async () => {
    if (!userId) return
    setBusy('go')
    setError(null)
    try {
      const mine = await listMyPlaces(userId)
      const existing = mine.find((p) => distanceMeters(p, event) < 50)
      const place =
        existing ??
        (await createPlace({
          name: (event.venue || event.title).slice(0, 40).trim() || 'Sortie',
          icon: ICONS[event.category],
          color: '#F2C94C',
          lat: event.lat,
          lng: event.lng,
          note: `${event.title} · ${when.label}`.slice(0, 200),
        }))
      navigate(`/lieux/${place.id}/y-aller`)
    } catch (err) {
      setError(
        err instanceof ApiError && err.details ? err.details : 'Impossible de préparer le trajet. Réessaie.',
      )
      setBusy(null)
    }
  }

  const back = () => {
    if (window.history.state?.idx > 0) navigate(-1)
    else navigate('/sortir', { replace: true })
  }

  const inviter = received ? people.get(received.from_id) : undefined
  const ended = Date.parse(event.ends_at) < now.getTime()

  return (
    <main className={styles.detail}>
      <div className={styles.hero} data-cat={event.category}>
        {event.image_url && !imageFailed ? (
          <img src={event.image_url} alt="" onError={() => setImageFailed(true)} />
        ) : (
          <span className={styles.heroEmoji}>{category.emoji}</span>
        )}
        <button type="button" className={`${search.roundButton} ${styles.heroBack}`} onClick={back} aria-label="Retour">
          <ChevronLeftIcon />
        </button>
      </div>

      <div className={styles.body}>
        {received && received.status === 'pending' && (
          <div className={styles.invitation}>
            {inviter && <Avatar name={inviter.display_name} color={inviter.avatar_color} config={inviter.avatar_config} onboarded={inviter.onboarded} size="md" />}
            <p>
              <strong>{inviter ? firstName(inviter.display_name) : 'Un pote'}</strong> t’invite. Tu viens ?
            </p>
            <div className={styles.invitationActions}>
              <button type="button" className={ui.primary} disabled={busy !== null} onClick={() => void respond(true)}>
                {busy === 'going' ? '…' : 'J’y vais !'}
              </button>
              <button type="button" className={ui.secondary} disabled={busy !== null} onClick={() => void respond(false)}>
                Pas cette fois
              </button>
            </div>
          </div>
        )}
        {received && received.status === 'going' && <p className={styles.going}>✅ Tu as dit que tu y vas !</p>}

        <p className={`${styles.when} ${when.live ? styles.live : ''}`}>{ended ? 'Terminé' : when.label}</p>
        <h1 className={styles.title}>{event.title}</h1>

        <div className={styles.facts}>
          <span className={styles.fact}>
            {category.emoji} {category.label}
          </span>
          {event.is_free === true && <span className={`${styles.fact} ${styles.factFree}`}>Gratuit</span>}
          {distance !== null && <span className={`${styles.fact} ${styles.factAccent}`}>À {formatDistance(distance)}</span>}
          {note && <span className={`${styles.fact} ${styles.factWarn}`}>{note}</span>}
        </div>

        <p className={styles.place}>
          <strong>📍 {event.venue || 'Sur place'}</strong>
          {(event.address || event.city) && <span>{[event.address, event.city].filter(Boolean).join(', ')}</span>}
        </p>
        {event.price_text && event.is_free !== true && <p className={styles.price}>🎟️ {event.price_text}</p>}
        {event.summary && <p className={styles.summary}>{event.summary}</p>}

        {!isCancelled(event) && !ended && (
          <>
            <button type="button" className={`${ui.primary} ${ui.full} ${styles.goBig}`} disabled={busy !== null} onClick={() => void go()}>
              {busy === 'go' ? 'Préparation…' : 'Y aller'}
            </button>
            <button type="button" className={`${ui.secondary} ${ui.full}`} onClick={() => setInviteOpen(true)}>
              💌 Viens avec moi
            </button>
          </>
        )}
        {error && (
          <p className={ui.error} role="alert">
            {error}
          </p>
        )}

        {sent.length > 0 && (
          <section className={styles.crew}>
            <h2>Ta bande</h2>
            <ul>
              {sent.map((i) => {
                const f = people.get(i.to_id)
                return (
                  <li key={i.id}>
                    {f && <Avatar name={f.display_name} color={f.avatar_color} config={f.avatar_config} onboarded={f.onboarded} size="sm" />}
                    <span className={styles.crewName}>{f ? firstName(f.display_name) : 'Un pote'}</span>
                    <span className={styles.crewStatus} data-status={i.status}>
                      {STATUS_LABEL[i.status]}
                    </span>
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        {event.link && (
          <a className={styles.more} href={event.link} target="_blank" rel="noopener noreferrer">
            Plus d’infos sur le site de l’organisateur ›
          </a>
        )}
        <p className={styles.credits}>
          {attribution(event)}
          {event.image_credits && event.image_url && !imageFailed && ` · Photo : ${event.image_credits}`}
        </p>
      </div>

      <EventInviteSheet key={inviteOpen ? 'open' : 'closed'} open={inviteOpen} event={event} userId={userId} sent={sent} onClose={() => setInviteOpen(false)} onSent={loadInvites} />
    </main>
  )
}

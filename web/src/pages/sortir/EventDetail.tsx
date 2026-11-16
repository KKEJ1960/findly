import { useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router'
import { Avatar } from '../../components/Avatar'
import { EventInviteSheet } from '../../components/EventInviteSheet'
import { Fanion } from '../../components/Fanion'
import { ChevronLeftIcon, PinIcon } from '../../components/icons'
import { PageSkeleton } from '../../components/PageSkeleton'
import { Sheet } from '../../components/Sheet'
import { Poster } from '../../components/Poster'
import { useMyFriends } from '../../hooks/useMyFriends'
import { useMyPlaces } from '../../hooks/useMyPlaces'
import { useNow } from '../../hooks/useNow'
import { usePosition } from '../../hooks/usePosition'
import { ApiError } from '../../lib/api'
import type { PlaceIconName } from '../../lib/database.types'
import {
  attribution,
  categoryOf,
  dateParts,
  dayOf,
  getEvent,
  isCancelled,
  isSponsored,
  REPORT_REASONS,
  reportEvent,
  trackSponsored,
  type ReportReason,
  addPlan,
  listEventInvites,
  listMyPlans,
  removePlan,
  respondEventInvite,
  statusNote,
  timeOf,
  type EventInviteRow,
  type EventRow,
} from '../../lib/events'
import { distanceMeters, formatDistance } from '../../lib/geo'
import { firstName } from '../../lib/people'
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

const STATUS_LABEL: Record<EventInviteRow['status'], string> = { pending: 'Pas encore répondu', going: 'Vient !', declined: 'Pas dispo' }

function ClockIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  )
}

function TicketIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4z" />
      <path d="M14 6v12" strokeDasharray="2 2.5" />
    </svg>
  )
}

function Detail({ event }: { event: EventRow }) {
  const session = useSession()
  const userId = session.user?.id ?? null
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const minute = useNow(60_000)
  const now = useMemo(() => new Date(minute), [minute])
  const { fix } = usePosition(true)
  const { friends } = useMyFriends(userId)
  const { places } = useMyPlaces(userId)
  const [invites, setInvites] = useState<EventInviteRow[]>([])
  const [inviteOpen, setInviteOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  // Dans mes sorties prévues ? (null : pas encore su)
  const [planned, setPlanned] = useState<boolean | null>(null)
  useEffect(() => {
    if (!userId) return
    let alive = true
    listMyPlans(userId)
      .then((plans) => alive && setPlanned(plans.some((p) => p.event.id === event.id)))
      .catch(() => alive && setPlanned(false))
    return () => {
      alive = false
    }
  }, [userId, event.id])

  const togglePlan = async () => {
    if (!userId || planned === null) return
    setBusy('plan')
    setError(null)
    try {
      if (planned) await removePlan(userId, event.id)
      else await addPlan(userId, event.id)
      setPlanned(!planned)
    } catch {
      setError('Impossible de mettre à jour tes sorties. Réessaie.')
    } finally {
      setBusy(null)
    }
  }
  const [error, setError] = useState<string | null>(null)
  const [reportOpen, setReportOpen] = useState(false)
  const [reportReason, setReportReason] = useState<ReportReason | null>(null)
  const [reportDone, setReportDone] = useState(false)
  const [sponsored] = useState(() => isSponsored(event))

  // Annonce sponsorisée ouverte : une ouverture pour l'entreprise (anonyme).
  useEffect(() => {
    if (sponsored) trackSponsored(event.id, 'click')
  }, [sponsored, event.id])

  const category = categoryOf(event.category)
  const day = dayOf(event, now)
  const date = dateParts(event.starts_at)
  const note = statusNote(event)
  const distance = fix ? distanceMeters(fix, event) : null
  const people = useMemo(() => new Map((friends ?? []).map((f) => [f.id, f])), [friends])

  // Le fanion le plus proche (250 m), s'il y en a un : c'est pour ça qu'on est là.
  const near = useMemo(() => {
    let best: { name: string; icon: PlaceIconName; color: string; d: number } | null = null
    for (const p of places ?? []) {
      const d = distanceMeters(p, event)
      if (d <= 250 && (!best || d < best.d)) best = { name: p.name, icon: p.icon, color: p.color, d }
    }
    return best
  }, [places, event])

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
      // « J'y vais » à une invitation : la sortie rejoint mes sorties prévues.
      if (going && userId) {
        await addPlan(userId, event.id).catch(() => undefined)
        setPlanned(true)
      }
      params.delete('invitation')
      setParams(params, { replace: true })
      loadInvites()
    } catch (err) {
      setError(err instanceof ApiError && err.details ? err.details : 'Réponse impossible. Réessaie.')
    } finally {
      setBusy(null)
    }
  }

  /** « Y aller » : guidage jusqu'au lieu exact de la sortie, sans l'ajouter à Mes lieux. */
  const go = () => {
    if (sponsored) trackSponsored(event.id, 'go')
    navigate(`/sortir/${event.id}/y-aller`)
  }

  const back = () => {
    if (window.history.state?.idx > 0) navigate(-1)
    else navigate('/sortir', { replace: true })
  }

  const inviter = received ? people.get(received.from_id) : undefined
  const ended = Date.parse(event.ends_at) < now.getTime()
  const open = !isCancelled(event) && !ended

  return (
    <main className={styles.detail}>
      <div className={styles.hero}>
        <Poster event={event} size="lg" className={styles.heroPoster} />
        <button type="button" className={`${search.roundButton} ${styles.heroBack}`} onClick={back} aria-label="Retour">
          <ChevronLeftIcon />
        </button>
      </div>

      <div className={styles.sheet}>
        <div className={styles.bigTicket}>
          <span className={styles.bigDate} aria-hidden="true">
            <span>{date.weekday}</span>
            <span>{date.day}</span>
            <span>{date.month}</span>
          </span>
          <span className={styles.bigInfo}>
            <span className={`${styles.when} ${day.key === 'live' ? styles.live : ''}`}>{ended ? 'Terminé' : day.label}</span>
            <h1 className={styles.title}>{event.title}</h1>
            <span className={styles.kind}>
              {category.label}
              {sponsored && <span className={styles.sponsoredTag}>Sponsorisé</span>}
            </span>
          </span>
        </div>

        {received && received.status === 'pending' && (
          <div className={styles.invitation}>
            {inviter && <Avatar name={inviter.display_name} color={inviter.avatar_color} config={inviter.avatar_config} onboarded={inviter.onboarded} size="md" />}
            <p>{inviter ? firstName(inviter.display_name) : 'Un pote'} t’emmène. Tu viens ?</p>
            <div className={styles.invitationActions}>
              <button type="button" className={ui.primary} disabled={busy !== null} onClick={() => void respond(true)}>
                {busy === 'going' ? '…' : 'J’y vais !'}
              </button>
              <button type="button" className={styles.invitationNo} disabled={busy !== null} onClick={() => void respond(false)}>
                Pas cette fois
              </button>
            </div>
          </div>
        )}
        {received && received.status === 'going' && <p className={styles.going}>Tu as dit oui : on se retrouve là-bas !</p>}

        {near && (
          <p className={styles.nearFlag}>
            <Fanion icon={near.icon} color={near.color} size={26} />
            <span>
              {near.d < 60 ? 'Pile à ton fanion' : `À ${formatDistance(near.d)} de ton fanion`} <strong>{near.name}</strong>
            </span>
          </p>
        )}

        {note && <span className={styles.warn}>{note}</span>}

        <ul className={styles.facts}>
          <li className={styles.fact}>
            <span className={styles.factIcon}>
              <PinIcon size={20} />
            </span>
            <span className={styles.factText}>
              {event.venue || 'Sur place'}
              <span>
                {[event.address, event.city].filter(Boolean).join(', ')}
                {distance !== null && ` · à ${formatDistance(distance)} de toi`}
              </span>
            </span>
          </li>
          <li className={styles.fact}>
            <span className={styles.factIcon}>
              <ClockIcon />
            </span>
            <span className={styles.factText}>
              {day.key === 'live' ? `Jusqu’à ${timeOf(event.ends_at)}` : `De ${timeOf(event.starts_at)} à ${timeOf(event.ends_at)}`}
              <span>{day.key === 'live' ? 'Ça a déjà commencé' : day.heading}</span>
            </span>
          </li>
          {(event.is_free !== null || event.price_text) && (
            <li className={styles.fact}>
              <span className={styles.factIcon}>
                <TicketIcon />
              </span>
              <span className={styles.factText}>
                {event.is_free ? <span className={styles.factFree}>Gratuit</span> : 'Entrée'}
                {event.price_text && !event.is_free && <span>{event.price_text}</span>}
              </span>
            </li>
          )}
        </ul>

        {event.summary && <p className={styles.summary}>{event.summary}</p>}

        {open && (
          <div className={styles.actions}>
            <button type="button" className={`${ui.primary} ${ui.full} ${styles.goBig}`} disabled={busy !== null} onClick={() => void go()}>
              {busy === 'go' ? 'Préparation…' : 'Y aller'}
            </button>
            <button type="button" className={`${ui.secondary} ${ui.full}`} onClick={() => setInviteOpen(true)}>
              Viens avec moi
            </button>
            {planned !== null && (
              <button
                type="button"
                className={`${planned ? styles.planOn : ui.secondary} ${ui.full}`}
                aria-pressed={planned}
                disabled={busy !== null}
                onClick={() => void togglePlan()}
              >
                {busy === 'plan' ? '…' : planned ? '✓ Dans mes sorties prévues' : 'Je compte y aller'}
              </button>
            )}
            {planned && <p className={styles.planHint}>Elle t’attend dans l’onglet Lieux jusqu’à la fin de l’événement.</p>}
          </div>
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
            Plus d’infos chez l’organisateur ›
          </a>
        )}
        <p className={styles.credits}>
          {event.source === 'pro' ? (
            attribution(event)
          ) : (
            // Licence Ouverte 2.0 : l'organisation qui publie, la date de mise à jour et la licence.
            <>
              Source :{' '}
              {event.licensor && event.licensor_url && /^https?:\/\//i.test(event.licensor_url) ? (
                <a href={event.licensor_url} target="_blank" rel="noopener noreferrer">
                  {event.licensor}
                </a>
              ) : (
                (event.licensor ?? 'l’organisateur')
              )}{' '}
              via OpenAgenda
              {event.source_updated_at && ` · mis à jour le ${new Date(event.source_updated_at).toLocaleDateString('fr-FR')}`}
              {' · '}
              <a href="https://www.etalab.gouv.fr/licence-ouverte-open-licence/" target="_blank" rel="noopener noreferrer">
                Licence Ouverte
              </a>
              {event.image_credits && event.image_url && ` · Photo : ${event.image_credits}`}
            </>
          )}
        </p>
        <button type="button" className={styles.reportLink} onClick={() => setReportOpen(true)}>
          {sponsored ? 'Signaler cette annonce' : 'Signaler un problème'}
        </button>
      </div>

      <Sheet open={reportOpen} title={reportDone ? 'Merci !' : 'Qu’est-ce qui ne va pas ?'} onClose={() => setReportOpen(false)}>
        {reportDone ? (
          <p className={styles.reportThanks}>On regarde ça très vite. Les annonces trompeuses sont retirées de Findly.</p>
        ) : (
          <div className={styles.reportList}>
            {REPORT_REASONS.map((r) => (
              <button key={r.id} type="button" aria-pressed={reportReason === r.id} onClick={() => setReportReason(r.id)}>
                {r.label}
              </button>
            ))}
            <button
              type="button"
              className={`${ui.primary} ${ui.full}`}
              disabled={!reportReason || busy !== null}
              onClick={() => {
                if (!reportReason) return
                setBusy('report')
                reportEvent(event.id, reportReason)
                  .then(() => setReportDone(true))
                  .catch(() => setError('Signalement impossible. Réessaie.'))
                  .finally(() => setBusy(null))
              }}
            >
              Envoyer
            </button>
          </div>
        )}
      </Sheet>

      <EventInviteSheet
        key={inviteOpen ? 'open' : 'closed'}
        open={inviteOpen}
        event={event}
        userId={userId}
        sent={sent}
        onClose={() => setInviteOpen(false)}
        onSent={() => {
          if (sponsored) trackSponsored(event.id, 'invite')
          loadInvites()
        }}
      />
    </main>
  )
}

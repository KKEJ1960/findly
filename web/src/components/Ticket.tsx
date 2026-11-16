import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { formatDistance } from '../lib/geo'
import { categoryOf, dateParts, dayOf, isSponsored, statusNote, timeOf, trackSponsored, type EventRow } from '../lib/events'
import type { PlaceIconName } from '../lib/database.types'
import { useUnseen } from '../realtime/unseenContext'
import { Fanion } from './Fanion'
import { Poster } from './Poster'
import styles from './Ticket.module.css'

type Props = {
  event: EventRow & { sponsored?: boolean }
  now: Date
  /** Le fanion à côté duquel ça se passe. */
  place?: { name: string; icon: PlaceIconName; color: string; distance: number }
  /** Distance depuis ma position (section « pas loin de toi »). */
  distance?: number
  compact?: boolean
}

/**
 * Un événement en billet : l'affiche, une ligne perforée, puis le talon (date
 * comme une page d'éphéméride) et l'essentiel. Toute la carte ouvre la fiche.
 */
export function Ticket({ event, now, place, distance, compact = false }: Props) {
  const date = dateParts(event.starts_at)
  const day = dayOf(event, now)
  const note = statusNote(event)
  const live = day.key === 'live'
  const sponsored = isSponsored(event)
  const ref = useRef<HTMLAnchorElement>(null)
  // Une notification pointe ici et je ne l'ai pas encore ouverte.
  const fresh = useUnseen().has(`/sortir/${event.id}`)

  // Annonce sponsorisée vraiment vue (à moitié à l'écran) : une vue pour l'entreprise.
  useEffect(() => {
    const el = ref.current
    if (!sponsored || !el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          trackSponsored(event.id, 'view')
          io.disconnect()
        }
      },
      { threshold: 0.5 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [sponsored, event.id])

  return (
    <Link ref={ref} to={`/sortir/${event.id}`} className={`${styles.ticket} ${compact ? styles.compact : ''} ${sponsored ? styles.sponsoredTicket : ''}`}>
      <span className={styles.top}>
        <Poster event={event} size={compact ? 'sm' : 'md'} className={styles.poster} />
        {sponsored ? <span className={styles.sponsored}>Sponsorisé</span> : live && <span className={styles.live}>En ce moment</span>}
        {event.is_free && <span className={styles.free}>Gratuit</span>}
      </span>

      <span className={styles.perforation} aria-hidden="true" />

      <span className={styles.stub}>
        <span className={styles.date} aria-hidden="true">
          <span className={styles.weekday}>{date.weekday}</span>
          <span className={styles.day}>{date.day}</span>
          <span className={styles.month}>{date.month}</span>
        </span>
        <span className={styles.info}>
          {fresh && <span className={styles.fresh}>Nouveau</span>}
          <span className={styles.when}>
            {live ? `jusqu’à ${timeOf(event.ends_at)}` : timeOf(event.starts_at)}
            <span className={styles.kind}> · {categoryOf(event.category).label}</span>
          </span>
          <span className={styles.title}>{event.title}</span>
          {place ? (
            <span className={styles.near}>
              <Fanion icon={place.icon} color={place.color} size={18} />
              <span>
                {place.distance < 60 ? 'À ton fanion' : `À ${formatDistance(place.distance)} de`} <strong>{place.name}</strong>
              </span>
            </span>
          ) : (
            <span className={styles.where}>
              {event.venue || event.city}
              {distance !== undefined && ` · ${formatDistance(distance)}`}
            </span>
          )}
          {note && <span className={styles.note}>{note}</span>}
        </span>
      </span>
    </Link>
  )
}

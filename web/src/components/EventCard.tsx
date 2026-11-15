import { Link } from 'react-router'
import { formatDistance } from '../lib/geo'
import { categoryOf, statusNote, whenLabel, type EventNearRow } from '../lib/events'
import styles from './EventCard.module.css'

/** Une sortie : image (ou grand pictogramme), quand, où, à combien de mètres. */
export function EventCard({ event, now }: { event: EventNearRow; now: Date }) {
  const category = categoryOf(event.category)
  const when = whenLabel(event, now)
  const note = statusNote(event)
  return (
    <Link to={`/sortir/${event.id}`} className={styles.card}>
      <span className={styles.visual} data-cat={event.category}>
        {event.image_url ? <img src={event.image_url} alt="" loading="lazy" /> : <span className={styles.emoji}>{category.emoji}</span>}
        {event.is_free && <span className={styles.free}>Gratuit</span>}
      </span>
      <span className={styles.text}>
        <span className={`${styles.when} ${when.live ? styles.live : ''}`}>{when.label}</span>
        <span className={styles.title}>{event.title}</span>
        <span className={styles.where}>
          {category.emoji} {event.venue || event.city || category.label}
        </span>
        <span className={styles.meta}>
          <span className={styles.distance}>{formatDistance(event.distance_m)}</span>
          {note && <span className={styles.note}>{note}</span>}
        </span>
      </span>
    </Link>
  )
}

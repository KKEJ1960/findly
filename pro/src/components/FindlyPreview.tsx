import { capitalize, time } from '../lib/format'
import { CATEGORIES, type BusinessEvent } from '../lib/types'
import styles from './FindlyPreview.module.css'

/**
 * L'annonce telle que les gens la verront dans Findly : un téléphone, le journal
 * « Ça bouge à tes fanions », et le billet de l'événement marqué « Sponsorisé ».
 */
export function FindlyPreview({ event, businessName }: { event: BusinessEvent; businessName: string }) {
  const start = event.starts_at ? new Date(event.starts_at) : null
  const weekday = start ? start.toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '') : 'sam'
  const day = start ? String(start.getDate()) : '21'
  const month = start ? start.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '') : 'juin'
  const heading = start ? capitalize(start.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })) : 'Samedi 21 juin'
  const category = CATEGORIES.find((c) => c.id === event.category)?.label ?? 'Sortie'

  return (
    <div className={styles.phone} aria-label="Aperçu dans Findly">
      <div className={styles.notch} aria-hidden="true" />
      <div className={styles.screen}>
        <p className={styles.kicker}>Sortir</p>
        <p className={styles.headline}>Ça bouge à tes fanions</p>
        <p className={styles.day}>
          <span>{heading}</span>
        </p>
        <div className={styles.ticket}>
          <div className={styles.poster}>
            {event.poster_url ? <img src={event.poster_url} alt="" /> : <span className={styles.empty}>Ton affiche ici</span>}
            <span className={styles.sponsored}>Sponsorisé</span>
            {event.is_free && <span className={styles.free}>Gratuit</span>}
          </div>
          <div className={styles.perforation} aria-hidden="true" />
          <div className={styles.stub}>
            <span className={styles.date}>
              <span>{weekday}</span>
              <span>{day}</span>
              <span>{month}</span>
            </span>
            <span className={styles.info}>
              <span className={styles.when}>
                {start ? time(start.toISOString()) : '20:00'} <em>· {category}</em>
              </span>
              <span className={styles.title}>{event.title || 'Le nom de ton événement'}</span>
              <span className={styles.near}>À 150 m de son fanion « {event.venue || businessName} »</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

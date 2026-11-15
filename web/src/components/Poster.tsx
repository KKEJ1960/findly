import { useState } from 'react'
import { categoryOf, type EventRow } from '../lib/events'
import styles from './Poster.module.css'

/**
 * L'affiche d'un événement : la vraie image de l'organisateur, sinon une affiche
 * typographique (catégorie en bandeau, titre en gros, comme une affiche collée).
 */
export function Poster({ event, size = 'md', className = '' }: { event: Pick<EventRow, 'title' | 'category' | 'image_url' | 'venue' | 'city'>; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const [failed, setFailed] = useState(false)
  const category = categoryOf(event.category)
  if (event.image_url && !failed) {
    return (
      <span className={`${styles.poster} ${styles[size]} ${className}`}>
        <img src={event.image_url} alt="" loading="lazy" onError={() => setFailed(true)} />
      </span>
    )
  }
  return (
    <span className={`${styles.poster} ${styles.type} ${styles[size]} ${className}`} style={{ ['--ink' as string]: category.color }} aria-hidden="true">
      <span className={styles.band}>{category.label}</span>
      <span className={styles.headline}>{event.title}</span>
      <span className={styles.place}>{event.venue || event.city}</span>
    </span>
  )
}

import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useNow } from '../hooks/useNow'
import { dateParts, dayOf, listMyPlans, removePlan, timeOf, type PlannedOuting } from '../lib/events'
import styles from './PlannedOutings.module.css'

/** « dans 3 jours », « demain », « dans 2 h », « en ce moment ». */
function countdown(outing: PlannedOuting, now: Date): string {
  const start = Date.parse(outing.event.starts_at)
  const day = dayOf(outing.event, now)
  if (day.key === 'live') return `en ce moment · jusqu’à ${timeOf(outing.event.ends_at)}`
  const hours = (start - now.getTime()) / 3_600_000
  if (hours < 1) return `dans ${Math.max(1, Math.round(hours * 60))} min`
  if (hours < 12) return `dans ${Math.round(hours)} h`
  return `${day.label.toLowerCase()}`
}

/**
 * Mes sorties prévues, en haut de l'onglet Lieux : à part des fanions, et temporaires
 * (une sortie terminée disparaît d'elle-même). « Y aller » guide jusqu'au lieu exact.
 */
export function PlannedOutings({ userId }: { userId: string }) {
  const nowMs = useNow(60_000)
  const now = new Date(nowMs)
  const [outings, setOutings] = useState<PlannedOuting[] | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    listMyPlans(userId)
      .then((list) => alive && setOutings(list))
      .catch(() => alive && setOutings([]))
    return () => {
      alive = false
    }
  }, [userId])

  // Une sortie qui se termine pendant que l'écran est ouvert s'en va aussi.
  const visible = (outings ?? []).filter((o) => Date.parse(o.event.ends_at) > nowMs)
  if (visible.length === 0) return null

  const remove = async (eventId: string) => {
    setRemoving(eventId)
    try {
      await removePlan(userId, eventId)
      setOutings((list) => (list ?? []).filter((o) => o.event.id !== eventId))
    } finally {
      setRemoving(null)
    }
  }

  return (
    <section className={styles.section} aria-labelledby="planned-title">
      <h2 id="planned-title" className={styles.title}>
        Mes sorties prévues <span className={styles.count}>{visible.length}</span>
      </h2>
      <p className={styles.sub}>Elles partent toutes seules une fois l’événement terminé.</p>
      <ul className={styles.list}>
        {visible.map((outing) => {
          const e = outing.event
          const date = dateParts(e.starts_at)
          const live = dayOf(e, now).key === 'live'
          return (
            <li key={e.id} className={`${styles.card} ${live ? styles.live : ''}`}>
              <Link to={`/sortir/${e.id}`} className={styles.main}>
                <span className={styles.date} aria-hidden="true">
                  <span className={styles.weekday}>{date.weekday}</span>
                  <span className={styles.day}>{date.day}</span>
                  <span className={styles.month}>{date.month}</span>
                </span>
                <span className={styles.info}>
                  <span className={styles.when}>{countdown(outing, now)}</span>
                  <span className={styles.name}>{e.title}</span>
                  <span className={styles.where}>
                    {timeOf(e.starts_at)} · {e.venue || e.city}
                  </span>
                </span>
              </Link>
              <div className={styles.actions}>
                <Link to={`/sortir/${e.id}/y-aller`} className={styles.go}>
                  Y aller
                </Link>
                <button
                  type="button"
                  className={styles.remove}
                  disabled={removing !== null}
                  onClick={() => void remove(e.id)}
                  aria-label={`Je n’y vais plus : ${e.title}`}
                >
                  {removing === e.id ? '…' : 'Je n’y vais plus'}
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

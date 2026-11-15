import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useNow } from '../hooks/useNow'
import { categoryOf, dateParts, eventsNear, isNotReady, timeOf, type EventNearRow } from '../lib/events'
import { updatePlace, type Place } from '../lib/places'
import { supabase } from '../lib/supabase'
import styles from './PlaceEvents.module.css'

/** Rayon autour du fanion (m) : le même que pour les notifications côté serveur. */
const RADIUS_M = 150

/**
 * Fiche d'un lieu : « À venir ici » (30 jours) et, pour mes lieux, l'interrupteur
 * « Me prévenir quand il se passe quelque chose ici ».
 */
export function PlaceEvents({ place, mine }: { place: Place; mine: boolean }) {
  const [events, setEvents] = useState<EventNearRow[] | null>(null)
  const [ready, setReady] = useState(true)
  const [notify, setNotify] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  const now = new Date(useNow(60_000))

  useEffect(() => {
    let alive = true
    eventsNear({ lat: place.lat, lng: place.lng, radiusM: RADIUS_M, from: new Date(), to: new Date(Date.now() + 30 * 86_400_000), limit: 5 })
      .then((list) => {
        if (alive) setEvents(list)
      })
      .catch((err: unknown) => {
        if (!alive) return
        setEvents([])
        if (isNotReady(err)) setReady(false)
      })
    return () => {
      alive = false
    }
  }, [place.lat, place.lng])

  // Lu à part : la colonne n'existe qu'une fois le serveur à jour.
  useEffect(() => {
    if (!mine) return
    let alive = true
    supabase
      .from('places')
      .select('notify_events')
      .eq('id', place.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (alive && !error && data) setNotify(data.notify_events ?? true)
      })
    return () => {
      alive = false
    }
  }, [mine, place.id])

  const toggle = async () => {
    if (notify === null) return
    const next = !notify
    setNotify(next)
    setSaving(true)
    try {
      await updatePlace(place.id, { notify_events: next })
    } catch {
      setNotify(!next)
    } finally {
      setSaving(false)
    }
  }

  if (!ready) return null

  return (
    <section className={styles.section}>
      <h2 className={styles.heading}>À venir ici</h2>
      {events === null ? (
        <p className={styles.muted}>Je regarde ce qui est prévu…</p>
      ) : events.length === 0 ? (
        <p className={styles.muted}>Rien de prévu pour l’instant.</p>
      ) : (
        <ul className={styles.list}>
          {events.map((e) => (
            <li key={e.id}>
              <Link to={`/sortir/${e.id}`} className={styles.item}>
                <span className={styles.date} aria-hidden="true">
                  <span>{dateParts(e.starts_at).day}</span>
                  <span>{dateParts(e.starts_at).month}</span>
                </span>
                <span className={styles.text}>
                  <strong>{e.title}</strong>
                  <span>
                    {e.starts_at <= now.toISOString() ? 'En ce moment' : `${dateParts(e.starts_at).weekday} · ${timeOf(e.starts_at)}`} · {categoryOf(e.category).label}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {mine && notify !== null && (
        <label className={styles.toggle}>
          <input type="checkbox" role="switch" checked={notify} disabled={saving} onChange={() => void toggle()} />
          <span>Me prévenir quand il se passe quelque chose ici</span>
        </label>
      )}
    </section>
  )
}

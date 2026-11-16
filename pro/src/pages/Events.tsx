import { useEffect, useState } from 'react'
import { createEvent, errorText, listEvents } from '../lib/api'
import { dateShort, time } from '../lib/format'
import { navigate } from '../lib/router'
import { STATUS_LABEL, type Business, type BusinessEvent } from '../lib/types'
import ui from '../styles/ui.module.css'
import styles from './Events.module.css'

/** Mes événements : brouillons, en validation, en ligne, terminés. */
export default function Events({ business }: { business: Business }) {
  const [events, setEvents] = useState<BusinessEvent[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    listEvents()
      .then(setEvents)
      .catch(() => setEvents([]))
  }, [])

  const create = async () => {
    setBusy(true)
    setError(null)
    try {
      const e = await createEvent(business.id)
      navigate(`/evenements/${e.id}`)
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <>
      <div className={ui.pageHead}>
        <div>
          <p className={ui.kicker}>Événements</p>
          <h1 className={ui.title}>Tes événements</h1>
        </div>
        <button type="button" className={ui.primary} onClick={() => void create()} disabled={busy || business.status !== 'active'}>
          + Nouvel événement
        </button>
      </div>
      {error && <p className={ui.error}>{error}</p>}
      {events === null ? (
        <p className={ui.muted}>Chargement…</p>
      ) : events.length === 0 ? (
        <div className={styles.empty}>
          <p className={styles.emptyTitle}>Ton premier événement t’attend</p>
          <p className={ui.muted}>Concert, brunch, soirée, marché, atelier… Crée l’affiche en quelques minutes avec nos modèles.</p>
          <button type="button" className={ui.primary} onClick={() => void create()} disabled={busy}>
            Créer mon premier événement
          </button>
        </div>
      ) : (
        <ul className={styles.list}>
          {events.map((e) => (
            <li key={e.id}>
              <button type="button" className={styles.item} onClick={() => navigate(`/evenements/${e.id}`)}>
                <span className={styles.poster}>{e.poster_url ? <img src={e.poster_url} alt="" loading="lazy" /> : <span>Affiche à créer</span>}</span>
                <span className={styles.info}>
                  <span className={ui.status} data-status={e.status}>
                    {STATUS_LABEL[e.status]}
                  </span>
                  <strong>{e.title || 'Sans titre'}</strong>
                  <span className={ui.muted}>
                    {e.starts_at ? `${dateShort(e.starts_at)} · ${time(e.starts_at)}` : 'Date à choisir'}
                    {e.venue ? ` · ${e.venue}` : ''}
                  </span>
                  {e.status === 'approved' && e.promoted_until && <span className={styles.until}>Mis en avant jusqu’au {dateShort(e.promoted_until)}</span>}
                  {e.status === 'rejected' && e.reject_reason && <span className={styles.reason}>{e.reject_reason}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { EventCard } from '../../components/EventCard'
import { PageHeader } from '../../components/PageHeader'
import { Skeleton } from '../../components/Skeleton'
import { useNow } from '../../hooks/useNow'
import { usePosition } from '../../hooks/usePosition'
import { firstName } from '../../lib/people'
import { useMyFriends } from '../../hooks/useMyFriends'
import {
  CATEGORIES,
  eventsNear,
  isNotReady,
  listPendingInvites,
  PERIODS,
  whenLabel,
  type EventCategory,
  type EventInviteRow,
  type EventNearRow,
  type EventRow,
  type Period,
} from '../../lib/events'
import { useSession } from '../../session/useSession'
import ui from '../ui.module.css'
import styles from './sortir.module.css'

const RADII = [
  { m: 1500, label: 'À pied' },
  { m: 5000, label: '5 km' },
  { m: 15000, label: '15 km' },
]

/** /sortir : « Je m'ennuie, qu'est-ce qui se passe autour de moi ? » */
export default function Sortir() {
  const session = useSession()
  const userId = session.user?.id ?? null
  const now = new Date(useNow(60_000))
  const { fix, status } = usePosition(true)
  const [period, setPeriod] = useState<Period>('today')
  const [category, setCategory] = useState<EventCategory | null>(null)
  const [radius, setRadius] = useState(5000)
  const [result, setResult] = useState<{ key: string; events: EventNearRow[]; state: 'ok' | 'error' | 'soon' } | null>(null)
  const [invites, setInvites] = useState<{ invite: EventInviteRow; event: EventRow }[]>([])
  const { friends } = useMyFriends(userId)

  // Position arrondie (~300 m) : on ne relance la recherche que si on a vraiment bougé.
  const lat = fix ? Math.round(fix.lat / 0.003) * 0.003 : null
  const lng = fix ? Math.round(fix.lng / 0.004) * 0.004 : null
  const key = lat !== null && lng !== null ? `${lat.toFixed(3)},${lng.toFixed(3)}:${radius}:${period}:${category ?? 'all'}` : null
  const current = result && result.key === key ? result : null
  const events = current ? current.events : null
  const state = current?.state ?? 'ok'

  useEffect(() => {
    if (!key || lat === null || lng === null) return
    let alive = true
    eventsNear({ lat, lng, radiusM: radius, period, category })
      .then((list) => {
        if (alive) setResult({ key, events: list, state: 'ok' })
      })
      .catch((err: unknown) => {
        if (alive) setResult({ key, events: [], state: isNotReady(err) ? 'soon' : 'error' })
      })
    return () => {
      alive = false
    }
  }, [key, lat, lng, radius, period, category])

  useEffect(() => {
    if (!userId) return
    listPendingInvites(userId)
      .then(setInvites)
      .catch(() => setInvites([]))
  }, [userId])

  const names = useMemo(() => new Map((friends ?? []).map((f) => [f.id, firstName(f.display_name)])), [friends])

  return (
    <div className={ui.page}>
      <PageHeader title="Sortir" />
      <main className={styles.main}>
        <p className={styles.intro}>Ce qui se passe autour de toi. Choisis, invite un pote, et retrouvez-vous sur place.</p>

        {invites.length > 0 && (
          <section className={styles.invites} aria-label="Invitations">
            {invites.map(({ invite, event }) => (
              <Link key={invite.id} to={`/sortir/${event.id}?invitation=${invite.id}`} className={styles.invite}>
                <span className={styles.inviteEmoji} aria-hidden="true">
                  💌
                </span>
                <span>
                  <strong>{names.get(invite.from_id) ?? 'Un pote'} t’invite</strong>
                  <span>
                    {event.title} · {whenLabel(event, now).label}
                  </span>
                </span>
              </Link>
            ))}
          </section>
        )}

        <div className={styles.segmented} role="radiogroup" aria-label="Quand">
          {PERIODS.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={period === p.id} onClick={() => setPeriod(p.id)}>
              {p.label}
            </button>
          ))}
        </div>

        <div className={styles.chips} role="radiogroup" aria-label="Quoi">
          <button type="button" role="radio" aria-checked={category === null} onClick={() => setCategory(null)}>
            🌟 Tout
          </button>
          {CATEGORIES.map((c) => (
            <button key={c.id} type="button" role="radio" aria-checked={category === c.id} onClick={() => setCategory(c.id)}>
              {c.emoji} {c.label}
            </button>
          ))}
        </div>

        <div className={styles.radius} role="radiogroup" aria-label="Jusqu’où">
          {RADII.map((r) => (
            <button key={r.m} type="button" role="radio" aria-checked={radius === r.m} onClick={() => setRadius(r.m)}>
              {r.label}
            </button>
          ))}
        </div>

        {status === 'denied' ? (
          <div className={styles.empty}>
            <span className={styles.emptyEmoji}>📍</span>
            <p>Autorise la localisation pour voir ce qui se passe autour de toi. Ta position n’est jamais enregistrée.</p>
          </div>
        ) : state === 'soon' ? (
          <div className={styles.empty}>
            <span className={styles.emptyEmoji}>🛠️</span>
            <p>« Sortir » arrive très bientôt !</p>
          </div>
        ) : state === 'error' ? (
          <p className={ui.error} role="alert">
            Impossible de charger les sorties. Vérifie ta connexion.
          </p>
        ) : events === null ? (
          <div className={styles.list}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} height={116} />
            ))}
          </div>
        ) : events.length === 0 ? (
          <div className={styles.empty}>
            <span className={styles.emptyEmoji}>🔭</span>
            <p>Rien de prévu par ici pour l’instant. Essaie une autre date ou élargis la zone.</p>
            {radius < 15000 && (
              <button type="button" className={ui.secondary} onClick={() => setRadius(15000)}>
                Chercher jusqu’à 15 km
              </button>
            )}
          </div>
        ) : (
          <ul className={styles.list}>
            {events.map((e) => (
              <li key={e.id}>
                <EventCard event={e} now={now} />
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  )
}

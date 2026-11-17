import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Avatar } from '../../components/Avatar'
import { Fanion } from '../../components/Fanion'
import { ChevronLeftIcon } from '../../components/icons'
import { Skeleton } from '../../components/Skeleton'
import { Ticket } from '../../components/Ticket'
import { useMyFriends } from '../../hooks/useMyFriends'
import { useMyPlaces } from '../../hooks/useMyPlaces'
import { useNow } from '../../hooks/useNow'
import { usePosition } from '../../hooks/usePosition'
import {
  dateParts,
  dayOf,
  eventsAtMyPlaces,
  eventsNear,
  isNotReady,
  listPendingInvites,
  timeOf,
  type EventAtPlaceRow,
  type EventInviteRow,
  type EventNearRow,
  type EventRow,
} from '../../lib/events'
import { firstName } from '../../lib/people'
import { useUnseen } from '../../realtime/unseenContext'
import { useSession } from '../../session/useSession'
import search from '../search.module.css'
import ui from '../ui.module.css'
import styles from './sortir.module.css'

type Load<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'soon' } | { status: 'error' }

/**
 * /sortir : le journal de mes fanions. Ce qui se passe à côté des lieux que j'ai
 * choisis, jour par jour, puis un petit tour de ce qui se passe près de moi.
 * Aucun filtre : on montre, on ne fait pas chercher.
 */
export default function Sortir() {
  const session = useSession()
  const userId = session.user?.id ?? null
  const navigate = useNavigate()
  const minute = useNow(60_000)
  const now = useMemo(() => new Date(minute), [minute])
  const { places } = useMyPlaces(userId)
  const { friends } = useMyFriends(userId)
  const [mine, setMine] = useState<Load<EventAtPlaceRow[]>>({ status: 'loading' })
  const [invites, setInvites] = useState<{ invite: EventInviteRow; event: EventRow }[]>([])

  useEffect(() => {
    let alive = true
    eventsAtMyPlaces(14)
      .then((data) => {
        if (alive) setMine({ status: 'ready', data })
      })
      .catch((err: unknown) => {
        if (alive) setMine(isNotReady(err) ? { status: 'soon' } : { status: 'error' })
      })
    return () => {
      alive = false
    }
  }, [places])

  useEffect(() => {
    if (!userId) return
    listPendingInvites(userId)
      .then(setInvites)
      .catch(() => setInvites([]))
  }, [userId])

  const names = useMemo(() => new Map((friends ?? []).map((f) => [f.id, f])), [friends])
  const events = useMemo(() => (mine.status === 'ready' ? mine.data : []), [mine])

  // Les sorties qu'on vient de me signaler et que je n'ai pas encore ouvertes, la plus récente en premier.
  const { pathsUnder } = useUnseen()
  const freshPaths = pathsUnder('/sortir/')
  const freshKey = freshPaths.join('|')
  const fresh = useMemo(() => {
    const byId = new Map(events.map((e) => [e.id, e]))
    return freshKey
      .split('|')
      .map((p) => byId.get(p.slice('/sortir/'.length)))
      .filter((e): e is EventAtPlaceRow => !!e)
  }, [events, freshKey])

  // Le journal, jour par jour (« En ce moment », « Ce soir », « Demain », « Samedi 22 novembre »…).
  const days = useMemo(() => {
    const groups: { heading: string; items: EventAtPlaceRow[] }[] = []
    const shown = new Set(fresh.map((e) => e.id))
    for (const e of events) {
      if (shown.has(e.id)) continue
      const heading = dayOf(e, now).heading
      const last = groups[groups.length - 1]
      if (last && last.heading === heading) last.items.push(e)
      else groups.push({ heading, items: [e] })
    }
    if (fresh.length) groups.unshift({ heading: fresh.length > 1 ? 'Nouveaux pour toi' : 'Nouveau pour toi', items: fresh })
    return groups
  }, [events, fresh, now])

  const exclude = useMemo(() => new Set(events.map((e) => e.id)), [events])

  const back = () => {
    if (window.history.state?.idx > 0) navigate(-1)
    else navigate('/', { replace: true })
  }

  const hasPlaces = (places?.length ?? 0) > 0
  const fanions = (places ?? []).slice(0, 5)
  const busy = mine.status === 'ready' && events.length > 0

  return (
    <div className={styles.page}>
      <header className={styles.masthead}>
        <button type="button" className={`${search.roundButton} ${styles.back}`} onClick={back} aria-label="Retour">
          <ChevronLeftIcon />
        </button>
        <div className={styles.flags} aria-hidden="true">
          {fanions.length > 0 ? (
            fanions.map((p, i) => (
              <span key={p.id} className={styles.flag} style={{ ['--i' as string]: i }}>
                <Fanion icon={p.icon} color={p.color} size={34} />
              </span>
            ))
          ) : (
            <span className={styles.flag}>
              <Fanion icon="flag" color="#FF5A1F" size={34} />
            </span>
          )}
        </div>
        <p className={styles.kicker}>Sortir</p>
        <h1 className={styles.headline}>{busy ? 'Ça bouge à tes fanions' : hasPlaces ? 'Tes fanions sont calmes' : 'Tes coins, tes sorties'}</h1>
        <p className={styles.standfirst}>
          {busy
            ? `${events.length} rendez-vous à côté de tes lieux dans les deux prochaines semaines.`
            : hasPlaces
              ? 'Rien de prévu à côté de tes lieux pour l’instant. On te prévient dès que ça bouge.'
              : 'Plante un fanion sur tes endroits préférés : on te dira quand il s’y passe quelque chose.'}
        </p>
      </header>

      <main className={styles.main}>
        {invites.length > 0 && (
          <section className={styles.envelopes} aria-label="Invitations reçues">
            {invites.map(({ invite, event }) => {
              const from = names.get(invite.from_id)
              const date = dateParts(event.starts_at)
              return (
                <Link key={invite.id} to={`/sortir/${event.id}?invitation=${invite.id}`} className={styles.envelope}>
                  {from ? (
                    <Avatar name={from.display_name} color={from.avatar_color} config={from.avatar_config} onboarded={from.onboarded} size="md" />
                  ) : (
                    <span className={styles.envelopeSeal} aria-hidden="true" />
                  )}
                  <span className={styles.envelopeText}>
                    <strong>{from ? firstName(from.display_name) : 'Un pote'} t’emmène</strong>
                    <span>{event.title}</span>
                  </span>
                  <span className={styles.envelopeDate}>
                    {date.day} {date.month}
                    <small>{timeOf(event.starts_at)}</small>
                  </span>
                </Link>
              )
            })}
          </section>
        )}

        {mine.status === 'loading' ? (
          <div className={styles.grid}>
            <Skeleton height={300} />
            <Skeleton height={300} />
          </div>
        ) : mine.status === 'soon' ? (
          <Calm title="Ça arrive très vite" text="Les sorties à côté de tes fanions seront bientôt là." />
        ) : mine.status === 'error' ? (
          <p className={ui.error} role="alert">
            Impossible de charger tes sorties. Vérifie ta connexion.
          </p>
        ) : !hasPlaces && places !== null ? (
          <div className={styles.calm}>
            <Fanion icon="flag" color="#3EE0B0" size={84} className={styles.calmFlag} />
            <p>Ton bar, ton parc, ta salle de concert… Chaque fanion devient une antenne : concerts, marchés, fêtes, tu es le premier au courant.</p>
            <Link to="/lieux/planter" className={ui.primary}>
              Planter un fanion
            </Link>
          </div>
        ) : events.length === 0 ? (
          <Calm title="Calme plat" text="Rien de prévu à côté de tes fanions dans les deux semaines. Jette un œil à ce qui se passe près de toi." />
        ) : (
          days.map((group) => (
            <section key={group.heading} className={styles.day}>
              <h2 className={styles.dayHeading}>
                <span>{group.heading}</span>
              </h2>
              <ul className={styles.grid}>
                {group.items.map((e) => (
                  <li key={e.id}>
                    <Ticket event={e} now={now} place={{ name: e.place_name, icon: e.place_icon, color: e.place_color, distance: e.distance_m }} />
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}

        <AroundMe now={now} exclude={exclude} />

        <p className={styles.colophon}>Les sorties viennent des agendas publics des villes, salles et associations (OpenAgenda).</p>
      </main>
    </div>
  )
}

function Calm({ title, text }: { title: string; text: string }) {
  return (
    <div className={styles.calm}>
      <span className={styles.calmFlags} aria-hidden="true">
        <Fanion icon="flag" color="#F7F2EA" size={64} className={styles.calmFlag} />
        <span className={styles.zzz}>z z z</span>
      </span>
      <strong>{title}</strong>
      <p>{text}</p>
    </div>
  )
}

/** « Pas loin de toi » : seulement si on le demande (ou si la localisation est déjà permise). */
function AroundMe({ now, exclude }: { now: Date; exclude: Set<string> }) {
  const [wanted, setWanted] = useState(false)
  const { fix, status } = usePosition(wanted)
  const [result, setResult] = useState<{ key: string; events: EventNearRow[] } | null>(null)

  // Localisation déjà permise : on montre directement, sans rien demander.
  useEffect(() => {
    let alive = true
    navigator.permissions
      ?.query({ name: 'geolocation' })
      .then((perm) => {
        if (alive && perm.state === 'granted') setWanted(true)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const lat = fix ? Math.round(fix.lat / 0.005) * 0.005 : null
  const lng = fix ? Math.round(fix.lng / 0.007) * 0.007 : null
  const key = lat !== null && lng !== null ? `${lat.toFixed(3)},${lng.toFixed(3)}` : null

  useEffect(() => {
    if (!key || lat === null || lng === null) return
    let alive = true
    eventsNear({ lat, lng, radiusM: 4000, to: new Date(Date.now() + 3 * 86_400_000), limit: 30 })
      .then((events) => {
        if (alive) setResult({ key, events })
      })
      .catch(() => {
        if (alive) setResult({ key, events: [] })
      })
    return () => {
      alive = false
    }
  }, [key, lat, lng])

  const events = result && result.key === key ? result.events.filter((e) => !exclude.has(e.id)).slice(0, 12) : null

  return (
    <section className={styles.around}>
      <h2 className={styles.dayHeading}>
        <span>Pas loin de toi</span>
      </h2>
      {!wanted ? (
        <button type="button" className={styles.aroundAsk} onClick={() => setWanted(true)}>
          <span className={styles.radar} aria-hidden="true" />
          <span className={styles.aroundAskText}>
            <strong>Et autour de toi ?</strong>
            <span>Les 3 prochains jours, à quelques minutes. Ta position n’est jamais enregistrée.</span>
          </span>
        </button>
      ) : status === 'denied' ? (
        <p className={styles.aroundNote}>La localisation est bloquée : autorise-la dans ton navigateur pour voir ce qui se passe autour de toi.</p>
      ) : events === null ? (
        <div className={styles.carousel}>
          <Skeleton height={250} />
          <Skeleton height={250} />
        </div>
      ) : events.length === 0 ? (
        <p className={styles.aroundNote}>Rien d’autre dans le coin pour les 3 prochains jours.</p>
      ) : (
        <ul className={styles.carousel}>
          {events.map((e) => (
            <li key={e.id}>
              <Ticket event={e} now={now} distance={e.distance_m} compact />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

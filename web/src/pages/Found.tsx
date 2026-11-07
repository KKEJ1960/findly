import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { Avatar } from '../components/Avatar'
import { BadgeWatcher } from '../components/Badges'
import { PinIcon } from '../components/icons'
import { PageSkeleton } from '../components/PageSkeleton'
import { useSearchDetails } from '../hooks/useSearchDetails'
import { listMyFriends } from '../lib/api'
import { firstName } from '../lib/people'
import { useSession } from '../session/useSession'
import styles from './Found.module.css'
import ui from './ui.module.css'

// Confettis : positions et couleurs fixes (pas d'aléatoire au rendu).
const CONFETTI = Array.from({ length: 28 }, (_, i) => ({
  left: (i * 37) % 100,
  delay: ((i * 13) % 20) / 10,
  duration: 2.6 + ((i * 7) % 10) / 10,
  color: ['#ff5a1f', '#f7f2ea', '#3ee0b0', '#ffc94d'][i % 4],
  rotate: (i * 53) % 360,
}))

/** /retrouve/:id — « Retrouvés ! » après « On s'est trouvés » (la session est terminée). */
export default function Found() {
  const { sessionId } = useParams()
  const session = useSession()
  const userId = session.user?.id ?? null
  const { details } = useSearchDetails(sessionId, userId)
  const [count, setCount] = useState<number | null>(null)

  const peerId = details?.peer.id
  useEffect(() => {
    if (!peerId) return
    let cancelled = false
    listMyFriends()
      .then((friends) => !cancelled && setCount(friends.find((f) => f.id === peerId)?.foundCount ?? null))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [peerId])

  if (details === undefined) return <PageSkeleton />
  const me = session.status === 'ready' ? session.profile : null
  const name = details ? firstName(details.peer.display_name) : 'ton pote'

  return (
    <main className={styles.screen}>
      <div className={styles.confetti} aria-hidden="true">
        {CONFETTI.map((c, i) => (
          <span
            key={i}
            style={{
              left: `${c.left}%`,
              background: c.color,
              animationDelay: `${c.delay}s`,
              animationDuration: `${c.duration}s`,
              transform: `rotate(${c.rotate}deg)`,
            }}
          />
        ))}
      </div>

      {/* Les deux avatars créés par les utilisateurs se rejoignent au centre. */}
      <div className={styles.meet} role="img" aria-label={`Toi et ${name}, enfin réunis`}>
        <span className={styles.burst} aria-hidden="true" />
        <span className={styles.sparks} aria-hidden="true">
          {Array.from({ length: 8 }, (_, i) => (
            <span key={i} style={{ transform: `rotate(${i * 45}deg)` }} />
          ))}
        </span>
        <span className={styles.pin} aria-hidden="true">
          <PinIcon size={40} />
        </span>
        <span className={`${styles.person} ${styles.left}`}>
          {me && (
            <Avatar name={me.display_name} color={me.avatar_color} config={me.avatar_config} onboarded={me.onboarded} size="xl" me expression="joyful" />
          )}
          <span className={styles.who}>Toi</span>
        </span>
        <span className={`${styles.person} ${styles.right}`}>
          {details && (
            <Avatar
              name={details.peer.display_name}
              color={details.peer.avatar_color}
              config={details.peer.avatar_config}
              onboarded={details.peer.onboarded}
              size="xl"
              expression="joyful"
            />
          )}
          <span className={styles.who}>{name}</span>
        </span>
      </div>
      <h1 className={styles.title}>Retrouvés !</h1>

      <p className={styles.text}>
        {count !== null && count > 0
          ? `${name} et toi, vous vous êtes retrouvés ${count} fois.`
          : `${name} et toi, vous vous êtes retrouvés.`}
      </p>
      <p className={styles.muted}>La recherche est terminée : plus aucune position n’est partagée.</p>

      <Link to="/" className={`${ui.primary} ${styles.button}`}>
        Retour à l’accueil
      </Link>
      {/* Badges de retrouvailles (« Éclair », « Grande famille »…), fêtés juste après la célébration. */}
      <BadgeWatcher userId={session.user?.id ?? null} delay={3200} />
    </main>
  )
}

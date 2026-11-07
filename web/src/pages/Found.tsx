import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { Avatar } from '../components/Avatar'
import { Illustration } from '../components/Illustration'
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

      <Illustration name="found" className={styles.image} width={240} height={240} />
      <h1 className={styles.title}>Retrouvés !</h1>

      <div className={styles.pair}>
        {me && (
          <Avatar name={me.display_name} color={me.avatar_color} config={me.avatar_config} onboarded={me.onboarded} size="xl" me expression="joyful" />
        )}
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
      </div>

      <p className={styles.text}>
        {count !== null && count > 0
          ? `${name} et toi, vous vous êtes retrouvés ${count} fois.`
          : `${name} et toi, vous vous êtes retrouvés.`}
      </p>
      <p className={styles.muted}>La recherche est terminée : plus aucune position n’est partagée.</p>

      <Link to="/" className={`${ui.primary} ${styles.button}`}>
        Retour à l’accueil
      </Link>
    </main>
  )
}

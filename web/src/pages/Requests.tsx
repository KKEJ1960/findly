import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Avatar } from '../components/Avatar'
import { PageHeader } from '../components/PageHeader'
import { useNow } from '../hooks/useNow'
import { listIncomingSearches, type SearchDetails } from '../lib/api'
import { formatCountdown } from '../lib/geo'
import { firstName } from '../lib/people'
import { useRealtime } from '../realtime/useRealtime'
import { useSession } from '../session/useSession'
import ui from './ui.module.css'

/** /demandes : recherches reçues en attente de réponse. */
export default function Requests() {
  const session = useSession()
  const userId = session.user?.id ?? null
  const { searchesVersion } = useRealtime()
  const now = useNow()
  const [requests, setRequests] = useState<SearchDetails[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    listIncomingSearches(userId)
      .then((rows) => !cancelled && (setRequests(rows), setFailed(false)))
      .catch(() => !cancelled && (setRequests((prev) => prev ?? []), setFailed(true)))
    return () => {
      cancelled = true
    }
  }, [userId, searchesVersion])

  const visible = requests?.filter((r) => new Date(r.session.expires_at).getTime() > now) ?? null

  return (
    <div className={ui.page}>
      <PageHeader title="Demandes reçues" />
      <main className={ui.content}>
        {failed && (
          <p className={ui.error} role="alert">
            Les demandes n’ont pas pu être chargées.
          </p>
        )}
        {visible === null ? null : visible.length === 0 ? (
          <p className={ui.empty}>Aucune demande en attente.</p>
        ) : (
          <ul className={ui.list}>
            {visible.map(({ session: s, peer }) => (
              <li key={s.id}>
                <Link to={`/demande/${s.id}`} className={ui.row} style={{ color: 'inherit', textDecoration: 'none' }}>
                  <Avatar name={peer.display_name} color={peer.avatar_color} config={peer.avatar_config} onboarded={peer.onboarded} />
                  <span className={ui.rowText}>
                    <span className={ui.rowTitle}>{firstName(peer.display_name)} veut te retrouver</span>
                    <span className={ui.rowMeta}>Expire dans {formatCountdown(new Date(s.expires_at).getTime() - now)}</span>
                  </span>
                  <span className={ui.small}>Répondre</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  )
}

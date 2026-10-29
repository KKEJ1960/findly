import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { firstName } from '../lib/people'
import { useRealtime } from '../realtime/useRealtime'
import { Avatar } from './Avatar'
import { CloseIcon } from './icons'
import styles from './IncomingSearchBanner.module.css'

/**
 * Carte en haut de l'écran, en temps réel, quand un pote me cherche (application
 * ouverte). Cachée sur les écrans de cette même recherche.
 */
export function IncomingSearchBanner() {
  const { incomingSearch } = useRealtime()
  const { pathname } = useLocation()
  const [hiddenId, setHiddenId] = useState<string | null>(null)

  if (!incomingSearch) return null
  const { session, peer } = incomingSearch
  if (hiddenId === session.id) return null
  if (pathname === `/demande/${session.id}` || pathname === `/recherche/${session.id}`) return null

  const name = firstName(peer.display_name)
  const pending = session.status === 'pending'

  return (
    <div className={styles.wrap} role="status" aria-live="polite">
      <Link to={`/demande/${session.id}`} className={styles.card}>
        <Avatar name={peer.display_name} color={peer.avatar_color} config={peer.avatar_config} onboarded={peer.onboarded} size="md" />
        <span className={styles.text}>
          <span className={styles.title}>{pending ? `${name} veut te retrouver` : `Tu es visible pour ${name}`}</span>
          <span className={styles.subtitle}>{pending ? 'Touche pour répondre' : 'Touche pour voir ou arrêter'}</span>
        </span>
      </Link>
      <button type="button" className={styles.close} onClick={() => setHiddenId(session.id)} aria-label="Masquer">
        <CloseIcon size={18} />
      </button>
    </div>
  )
}

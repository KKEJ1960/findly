import { useEffect, useSyncExternalStore } from 'react'
import { useLocation } from 'react-router'
import { useNow } from '../hooks/useNow'
import { isLive, useSearchDetails } from '../hooks/useSearchDetails'
import { applyUpdate, isUpdateReady, subscribeUpdateReady } from '../lib/pwaUpdate'
import { useSession } from '../session/useSession'
import styles from './UpdateManager.module.css'

/** Écrans où un rechargement ferait perdre ce qui est en cours de saisie. */
const EDITING_PATHS: ReadonlySet<string> = new Set(['/bienvenue', '/profil/avatar'])

/**
 * Nouvelle version prête : tout de suite, sauf sur l'écran d'une recherche active ou
 * pendant une saisie (bandeau ; appliquée à la fin de la session ou en quittant l'écran).
 */
function PendingUpdate() {
  const { pathname } = useLocation()
  const session = useSession()
  const now = useNow(5_000)
  const sessionId = pathname.match(/^\/(?:recherche|demande)\/([^/]+)/)?.[1]
  const { details } = useSearchDetails(sessionId, session.user?.id ?? null)

  // Tant que l'état de la session est inconnu, on ne coupe rien.
  const searching = !!sessionId && (details === undefined || (details?.session.status === 'active' && isLive(details, now)))
  const editing = EDITING_PATHS.has(pathname)
  const protect = searching || editing

  useEffect(() => {
    if (!protect) applyUpdate()
  }, [protect])

  if (!protect) return null
  return (
    <div className={`${styles.banner} ${editing ? styles.floating : ''}`} role="status">
      <span>Nouvelle version disponible</span>
      <button type="button" className={styles.button} onClick={applyUpdate}>
        Mettre à jour
      </button>
    </div>
  )
}

export function UpdateManager() {
  const ready = useSyncExternalStore(subscribeUpdateReady, isUpdateReady)
  return ready ? <PendingUpdate /> : null
}

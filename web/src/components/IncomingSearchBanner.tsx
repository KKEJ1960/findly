import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { DESKTOP_QUERY, useMediaQuery } from '../hooks/useMediaQuery'
import { firstName } from '../lib/people'
import { useRealtime } from '../realtime/useRealtime'
import { Avatar } from './Avatar'
import { CloseIcon } from './icons'
import styles from './IncomingSearchBanner.module.css'

/** La page affiche-t-elle déjà cette recherche ? */
const onSearchPage = (pathname: string, id: string) => pathname === `/demande/${id}` || pathname === `/recherche/${id}`

/**
 * Bandeaux de recherche, en temps réel, sur toutes les pages :
 * - recherche ACTIVE (retrouvée aussi au lancement) : bandeau fixe en haut « Reprendre » ;
 * - demande reçue en attente : carte « {prénom} veut te retrouver ».
 * Cachés sur les écrans de la recherche concernée.
 */
export function IncomingSearchBanner() {
  const { incomingSearch, activeSearch } = useRealtime()
  const { pathname } = useLocation()
  const [hiddenId, setHiddenId] = useState<string | null>(null)
  // Accueil sur ordinateur : la colonne de gauche montre déjà la recherche et la demande.
  const homeDesktop = useMediaQuery(DESKTOP_QUERY) && pathname === '/'

  return (
    <>
      {activeSearch && !homeDesktop && !onSearchPage(pathname, activeSearch.session.id) && (
        <Link to={`/recherche/${activeSearch.session.id}`} className={styles.active}>
          <span className={styles.liveDot} aria-hidden="true" />
          <span className={styles.activeText}>Recherche en cours avec {firstName(activeSearch.peer.display_name)}</span>
          <span className={styles.resume}>Reprendre</span>
        </Link>
      )}

      {incomingSearch && !homeDesktop && hiddenId !== incomingSearch.session.id && !onSearchPage(pathname, incomingSearch.session.id) && (
        <div className={styles.wrap} role="status" aria-live="polite">
          <Link to={`/demande/${incomingSearch.session.id}`} className={styles.card}>
            <Avatar
              name={incomingSearch.peer.display_name}
              color={incomingSearch.peer.avatar_color}
              config={incomingSearch.peer.avatar_config}
              onboarded={incomingSearch.peer.onboarded}
              size="md"
            />
            <span className={styles.text}>
              <span className={styles.title}>{firstName(incomingSearch.peer.display_name)} veut te retrouver</span>
              <span className={styles.subtitle}>Touche pour répondre</span>
            </span>
          </Link>
          <button type="button" className={styles.close} onClick={() => setHiddenId(incomingSearch.session.id)} aria-label="Masquer">
            <CloseIcon size={18} />
          </button>
        </div>
      )}
    </>
  )
}

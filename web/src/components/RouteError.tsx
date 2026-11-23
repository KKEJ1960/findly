import { useEffect } from 'react'
import { isRouteErrorResponse, useRouteError } from 'react-router'
import { isStaleVersionError, reloadForNewVersion } from '../lib/chunkReload'
import { stopAllSharing } from '../lib/sessionChannel'
import { Illustration } from './Illustration'
import styles from './RouteError.module.css'

function technicalMessage(error: unknown): string {
  if (isRouteErrorResponse(error)) return `${error.status} ${error.statusText}\n${JSON.stringify(error.data, null, 2)}`
  if (error instanceof Error) return `${error.name}: ${error.message}\n\n${error.stack ?? ''}`
  return String(error)
}

/** Version courte (sans pile d'appels) montrée en ligne, avec la page et la version installée. */
function shortMessage(error: unknown): string {
  const what = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : error instanceof Error ? `${error.name}: ${error.message}` : String(error)
  return `${what.slice(0, 300)}\nPage : ${window.location.pathname}\nVersion : ${__APP_VERSION__}`
}

/** Écran d'erreur (errorElement de la route racine), au design Findly. */
export function RouteError() {
  const error = useRouteError()

  // Une erreur ne doit jamais laisser un partage de position ouvert.
  const stale = isStaleVersionError(error)
  useEffect(() => {
    stopAllSharing()
    if (import.meta.env.DEV) console.error('[Findly] erreur de rendu :', error)
    // Ancienne version restée ouverte après une mise en ligne : on passe sur la nouvelle.
    if (stale) reloadForNewVersion()
  }, [error, stale])

  return (
    <main className={styles.page}>
      <Illustration name="empty-requests" className={styles.image} width={220} height={220} />
      <h1 className={styles.title}>Oups, quelque chose a coincé</h1>
      <p className={styles.text}>Ce n’est pas de ta faute. Réessaie, et si ça recommence, préviens-nous.</p>
      <button type="button" className={styles.retry} onClick={() => window.location.reload()}>
        Réessayer
      </button>
      {/* Lien classique (rechargement complet) : le routeur peut être dans un état instable. */}
      <a href="/" className={styles.home}>
        Retour à l’accueil
      </a>
      {/* En ligne aussi, replié : une capture d'écran suffit pour savoir ce qui a coincé. */}
      <details className={styles.details}>
        <summary>Détails</summary>
        <pre>{import.meta.env.DEV ? technicalMessage(error) : shortMessage(error)}</pre>
      </details>
    </main>
  )
}

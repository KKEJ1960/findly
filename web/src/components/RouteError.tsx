import { useEffect } from 'react'
import { isRouteErrorResponse, useRouteError } from 'react-router'
import { stopAllSharing } from '../lib/sessionChannel'
import { Illustration } from './Illustration'
import styles from './RouteError.module.css'

function technicalMessage(error: unknown): string {
  if (isRouteErrorResponse(error)) return `${error.status} ${error.statusText}\n${JSON.stringify(error.data, null, 2)}`
  if (error instanceof Error) return `${error.name}: ${error.message}\n\n${error.stack ?? ''}`
  return String(error)
}

/** Écran d'erreur (errorElement de la route racine), au design Findly. */
export function RouteError() {
  const error = useRouteError()

  // Une erreur ne doit jamais laisser un partage de position ouvert.
  useEffect(() => {
    stopAllSharing()
    if (import.meta.env.DEV) console.error('[Findly] erreur de rendu :', error)
  }, [error])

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
      {import.meta.env.DEV && (
        <details className={styles.details}>
          <summary>Détails</summary>
          <pre>{technicalMessage(error)}</pre>
        </details>
      )}
    </main>
  )
}

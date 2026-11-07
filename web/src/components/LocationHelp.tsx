import styles from '../pages/search.module.css'
import ui from '../pages/ui.module.css'

const isIOS = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent)

/** Position refusée : comment l'autoriser (iPhone d'abord), puis réessayer. */
export function LocationHelp({
  onRetry,
  onStop,
  reason = 'Sans elle, ton pote ne peut pas te voir et la carte reste vide.',
  stopLabel = 'Arrêter la recherche',
}: {
  onRetry: () => void
  onStop: () => void
  reason?: string
  stopLabel?: string
}) {
  return (
    <div className={styles.help} role="alertdialog" aria-labelledby="location-help-title">
      <h2 id="location-help-title" className={styles.helpTitle}>
        Autorise ta position
      </h2>
      <p className={styles.text}>{reason}</p>
      {isIOS ? (
        <ol className={styles.steps}>
          <li>
            Ouvre <b>Réglages</b> › <b>Confidentialité et sécurité</b> › <b>Service de localisation</b> : il doit être activé.
          </li>
          <li>
            Dans la même liste, touche <b>Sites web Safari</b> et choisis <b>Lorsque l’app est active</b>.
          </li>
          <li>
            Puis <b>Réglages</b> › <b>Apps</b> › <b>Safari</b> › <b>Localisation</b> : choisis <b>Demander</b> ou <b>Autoriser</b>. Findly
            installé sur l’écran d’accueil utilise ce même réglage.
          </li>
          <li>Reviens ici et touche « Réessayer ».</li>
        </ol>
      ) : (
        <ol className={styles.steps}>
          <li>
            Touche l’icône à gauche de l’adresse (ou ⋮ › <b>Infos sur le site</b>).
          </li>
          <li>
            <b>Autorisations</b> › <b>Position</b> : choisis <b>Autoriser</b>.
          </li>
          <li>Vérifie aussi que la localisation du téléphone est activée, puis touche « Réessayer ».</li>
        </ol>
      )}
      <div className={styles.actions}>
        <button type="button" className={`${ui.primary} ${ui.full}`} onClick={onRetry}>
          Réessayer
        </button>
        <button type="button" className={`${ui.secondary} ${ui.full}`} onClick={onStop}>
          {stopLabel}
        </button>
      </div>
    </div>
  )
}

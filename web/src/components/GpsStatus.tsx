// Écrans et avertissements liés à MA position pendant une recherche.
import { formatDistance } from '../lib/geo'
import { isIOS } from '../lib/push'
import { unlockAudio } from '../lib/sound'
import styles from '../pages/search.module.css'
import ui from '../pages/ui.module.css'
import { LocationHelp } from './LocationHelp'

type Sharing = {
  gps: 'idle' | 'locating' | 'ok' | 'denied' | 'unavailable' | 'off'
  start: () => void
}

/** Premier essai au toucher (la demande d'autorisation d'iOS doit venir d'un geste). */
function SharePrompt({ name, onShare, onStop }: { name: string; onShare: () => void; onStop: () => void }) {
  return (
    <div className={styles.help} role="dialog" aria-labelledby="share-title">
      <h2 id="share-title" className={styles.helpTitle}>
        Partage ta position
      </h2>
      <p className={styles.text}>
        Pour que {name} te voie, Findly a besoin de ta position pendant la recherche. Elle n’est jamais enregistrée, et reste floue tant
        que vous êtes loin.
      </p>
      <div className={styles.actions}>
        <button type="button" className={`${ui.primary} ${ui.full}`} onClick={onShare}>
          Partager ma position
        </button>
        <button type="button" className={`${ui.secondary} ${ui.full}`} onClick={onStop}>
          Arrêter la recherche
        </button>
      </div>
    </div>
  )
}

/** POSITION_UNAVAILABLE ou TIMEOUT : conseils, nouvel essai automatique toutes les 15 s. */
function Unavailable({ onRetry, onStop }: { onRetry: () => void; onStop: () => void }) {
  return (
    <div className={styles.help} role="alertdialog" aria-labelledby="unavailable-title">
      <h2 id="unavailable-title" className={styles.helpTitle}>
        On n’arrive pas à te localiser
      </h2>
      <p className={styles.text}>Ta position est autorisée, mais le téléphone ne la trouve pas pour l’instant.</p>
      <ul className={styles.steps}>
        <li>Approche-toi d’une fenêtre ou sors quelques instants : le GPS capte mal à l’intérieur.</li>
        <li>
          Active le <b>Wi-Fi</b>, même sans te connecter à un réseau : il aide beaucoup à te situer.
        </li>
        <li>Vérifie que le mode Avion est coupé.</li>
      </ul>
      <p className={styles.muted} aria-live="polite">
        Nouvel essai automatique dans quelques secondes…
      </p>
      <div className={styles.actions}>
        <button type="button" className={`${ui.primary} ${ui.full}`} onClick={onRetry}>
          Réessayer maintenant
        </button>
        <button type="button" className={`${ui.secondary} ${ui.full}`} onClick={onStop}>
          Arrêter la recherche
        </button>
      </div>
    </div>
  )
}

/** Écran plein qui bloque la carte tant que ma position n'est pas partagée. null : rien à afficher. */
export function GpsGate({ sharing, name, onStop }: { sharing: Sharing; name: string; onStop: () => void }) {
  const share = () => {
    unlockAudio() // même toucher : le son du dernier mètre pourra jouer plus tard
    sharing.start()
  }
  if (sharing.gps === 'idle') return <SharePrompt name={name} onShare={share} onStop={onStop} />
  if (sharing.gps === 'denied') return <LocationHelp onRetry={share} onStop={onStop} />
  if (sharing.gps === 'unavailable') return <Unavailable onRetry={share} onStop={onStop} />
  return null
}

/** Au-delà de 1 000 m de précision : comment activer « Position exacte ». */
export function AccuracyWarning({ accuracy }: { accuracy: number }) {
  if (accuracy <= 1000) return null
  return (
    <details className={styles.warning}>
      <summary>Ta position est approximative (± {formatDistance(accuracy)})</summary>
      {isIOS() ? (
        <p>
          Ouvre <b>Réglages</b> › <b>Confidentialité et sécurité</b> › <b>Service de localisation</b> › <b>Sites web Safari</b>, et active{' '}
          <b>Position exacte</b>. Reviens ensuite sur Findly.
        </p>
      ) : (
        <p>
          Dans les réglages du téléphone, ouvre <b>Localisation</b> et active la <b>précision de la localisation</b> (ou « Position
          exacte ») pour ton navigateur.
        </p>
      )}
    </details>
  )
}

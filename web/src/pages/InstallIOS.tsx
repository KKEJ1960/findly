import { PageHeader } from '../components/PageHeader'
import { ShareIcon } from '../components/icons'
import { isStandalone } from '../lib/push'
import styles from './search.module.css'
import ui from './ui.module.css'

/** /installer-ios : ajouter Findly à l'écran d'accueil de l'iPhone. */
export default function InstallIOS() {
  return (
    <div className={ui.page}>
      <PageHeader title="Installer Findly" />
      <main className={ui.content}>
        {isStandalone() ? (
          <p className={ui.notice}>Findly est déjà installé sur ton écran d’accueil. Tout est prêt !</p>
        ) : (
          <>
            <p className={ui.muted}>
              Sur iPhone, les notifications ne marchent que pour une app ajoutée à l’écran d’accueil. La localisation y est aussi plus
              fiable.
            </p>
            <ol className={styles.steps}>
              <li>
                Dans <b>Safari</b>, touche le bouton <b>Partager</b> <ShareIcon size={18} /> (en bas de l’écran, ou en haut sur iPad).
              </li>
              <li>
                Fais défiler et touche <b>Sur l’écran d’accueil</b>.
              </li>
              <li>
                Touche <b>Ajouter</b> en haut à droite.
              </li>
              <li>
                Ouvre Findly <b>depuis la nouvelle icône</b>, reconnecte-toi si besoin, puis active les notifications dans les Paramètres.
              </li>
            </ol>
          </>
        )}
      </main>
    </div>
  )
}

import { useState } from 'react'
import { Link } from 'react-router'
import { ApiError, sendTestNotification } from '../lib/api'
import { enablePushNotifications, iosNeedsInstall, isIOS, PUSH_TIMEOUT_MESSAGE, pushSupported } from '../lib/push'
import ui from '../pages/ui.module.css'
import styles from './PushSettings.module.css'

type Feedback = { tone: 'ok' | 'error'; text: string } | null

const currentPermission = (): NotificationPermission | 'unsupported' =>
  pushSupported() ? Notification.permission : 'unsupported'

/** Réglages : activer les notifications sur cet appareil, les tester, ou savoir les débloquer. */
export function PushSettings() {
  const [permission, setPermission] = useState(currentPermission)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<Feedback>(null)

  const run = async (action: () => Promise<Feedback>) => {
    setBusy(true)
    setFeedback(null)
    try {
      setFeedback(await action())
    } catch (err) {
      const text =
        err instanceof ApiError && err.code === 'rate_limited'
          ? 'Tu as déjà envoyé 5 tests cette heure-ci. Réessaie plus tard.'
          : 'Impossible pour le moment. Vérifie ta connexion et réessaie.'
      setFeedback({ tone: 'error', text })
    } finally {
      setBusy(false)
      setPermission(currentPermission())
    }
  }

  const enable = () =>
    run(async () => {
      const result = await enablePushNotifications()
      if (result === 'enabled') return { tone: 'ok', text: 'Notifications activées sur cet appareil.' }
      if (result === 'denied') return null // le rappel « refusées » s'affiche
      if (result === 'sw_timeout') return { tone: 'error', text: PUSH_TIMEOUT_MESSAGE }
      return { tone: 'error', text: 'Ce navigateur ne gère pas les notifications.' }
    })

  const test = () =>
    run(async () => {
      // Réenregistre l'abonnement au passage (il a pu être supprimé par le téléphone).
      if ((await enablePushNotifications()) === 'sw_timeout') return { tone: 'error', text: PUSH_TIMEOUT_MESSAGE }
      await sendTestNotification()
      return { tone: 'ok', text: 'Envoyée ! Elle doit arriver dans quelques secondes, même dans une autre appli.' }
    })

  let body
  if (iosNeedsInstall()) {
    body = (
      <p className={styles.text}>
        Sur iPhone, les notifications ne marchent qu’avec Findly installé sur l’écran d’accueil.{' '}
        <Link to="/installer-ios" className={styles.link}>
          Voir comment
        </Link>
      </p>
    )
  } else if (permission === 'unsupported') {
    body = <p className={styles.text}>Ce navigateur ne gère pas les notifications.</p>
  } else if (permission === 'denied') {
    body = (
      <div className={styles.denied}>
        <strong>Les notifications sont bloquées</strong>
        {isIOS() ? (
          <p>
            Ouvre <b>Réglages</b> › <b>Notifications</b> › <b>Findly</b>, puis active <b>Autoriser les notifications</b>.
          </p>
        ) : (
          <p>
            Touche l’icône à gauche de l’adresse › <b>Autorisations</b> › <b>Notifications</b> : choisis <b>Autoriser</b>. Sur l’app
            installée : Réglages du téléphone › Applications › Findly › Notifications.
          </p>
        )}
      </div>
    )
  } else if (permission === 'default') {
    body = (
      <button type="button" className={`${ui.primary} ${ui.full}`} onClick={() => void enable()} disabled={busy}>
        {busy ? 'Activation…' : 'Activer les notifications'}
      </button>
    )
  } else {
    body = (
      <>
        <p className={styles.text}>Notifications activées sur cet appareil.</p>
        <button type="button" className={`${ui.secondary} ${ui.full}`} onClick={() => void test()} disabled={busy}>
          {busy ? 'Envoi…' : 'M’envoyer une notification de test'}
        </button>
      </>
    )
  }

  return (
    <div className={styles.block}>
      {body}
      {feedback && (
        <p className={feedback.tone === 'ok' ? ui.notice : ui.error} role="status">
          {feedback.text}
        </p>
      )}
    </div>
  )
}

import { useState, type Ref } from 'react'
import { enablePushNotifications, iosNeedsInstall, PUSH_TIMEOUT_MESSAGE, pushSupported } from '../../lib/push'
import styles from './Onboarding.module.css'
import { Scene } from './Scene'

type Props = {
  headingRef: Ref<HTMLHeadingElement>
  /** Enregistre le profil puis va vers `destination`. */
  onFinish: (destination: string) => void
  finishing: boolean
  /** Échec de l'enregistrement final (autre qu'un pseudo pris). */
  finishError: string | null
}

type PushState = 'idle' | 'working' | 'denied' | 'failed' | 'timeout'

export function NotificationsStep({ headingRef, onFinish, finishing, finishError }: Props) {
  const [pushState, setPushState] = useState<PushState>('idle')
  const busy = finishing || pushState === 'working'

  const heading = (
    <>
      <h1 ref={headingRef} tabIndex={-1} className={styles.title}>
        Dernières finitions
      </h1>
      <p className={styles.lead}>Sois prévenu quand un pote te cherche.</p>
      {finishError && (
        <p className={styles.alert} role="alert">
          {finishError}
        </p>
      )}
    </>
  )

  // iPhone/iPad dans le navigateur : les push n'existent qu'une fois Findly sur l'écran d'accueil.
  if (iosNeedsInstall()) {
    return (
      <>
        <div className={styles.body}>
          <Scene mini />
          {heading}
          <p className={styles.lead}>
            Sur iPhone, les notifications ne marchent qu’une fois Findly ajouté à ton écran d’accueil. Ça prend 10
            secondes.
          </p>
        <FaceIdPlaceholder />
        </div>
        <div className={styles.actions}>
          <button type="button" className={styles.primary} onClick={() => onFinish('/installer-ios')} disabled={busy}>
            Me montrer comment
          </button>
          <button type="button" className={styles.link} onClick={() => onFinish('/')} disabled={busy}>
            Plus tard
          </button>
        </div>
      </>
    )
  }

  const supported = pushSupported()
  const canActivate = supported && (pushState === 'idle' || pushState === 'working')

  const activate = async () => {
    setPushState('working')
    try {
      const result = await enablePushNotifications()
      if (result === 'enabled') onFinish('/')
      else setPushState(result === 'denied' ? 'denied' : result === 'sw_timeout' ? 'timeout' : 'failed')
    } catch (err) {
      console.error('Activation des notifications :', err)
      setPushState('failed')
    }
  }

  return (
    <>
      <div className={styles.body}>
        <Scene mini />
        {heading}
        <p className={styles.lead}>
          {supported
            ? 'On t’envoie une notification dès qu’un pote lance une recherche. Tu décides ensuite d’accepter ou non.'
            : 'Ton navigateur ne permet pas les notifications. Tu verras quand même les demandes en ouvrant Findly.'}
        </p>
        <div aria-live="polite">
          {pushState === 'denied' && (
            <p className={styles.alert}>
              Notifications refusées. Tu pourras les activer plus tard dans les réglages de ton navigateur.
            </p>
          )}
          {pushState === 'timeout' && <p className={styles.alert}>{PUSH_TIMEOUT_MESSAGE}</p>}
          {pushState === 'failed' && (
            <p className={styles.alert}>Impossible d’activer les notifications pour l’instant. Tu pourras réessayer.</p>
          )}
        </div>
        <FaceIdPlaceholder />
      </div>
      <div className={styles.actions}>
        {canActivate ? (
          <button type="button" className={styles.primary} onClick={() => void activate()} disabled={busy}>
            {pushState === 'working' ? 'Activation…' : 'Activer les notifications'}
          </button>
        ) : (
          <button type="button" className={styles.primary} onClick={() => onFinish('/')} disabled={busy}>
            {finishing ? 'Enregistrement…' : 'Continuer'}
          </button>
        )}
        {canActivate && (
          <button type="button" className={styles.link} onClick={() => onFinish('/')} disabled={busy}>
            Plus tard
          </button>
        )}
      </div>
    </>
  )
}

/** Emplacement réservé : activation de Face ID (prochaine étape). */
function FaceIdPlaceholder() {
  return (
    <div className={styles.comingSoon}>
      <span className={styles.comingSoonTitle}>Activer Face ID</span>
      <span className={styles.comingSoonHint}>Bientôt : connexion en un regard.</span>
    </div>
  )
}

import { useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router'
import { Avatar } from '../components/Avatar'
import { ReportForm } from '../components/ReportForm'
import { SignalOverlay } from '../components/SignalOverlay'
import { PageSkeleton } from '../components/PageSkeleton'
import { useLiveSearch } from '../hooks/useLiveSearch'
import { useMySettings } from '../hooks/useMySettings'
import { useNow } from '../hooks/useNow'
import { isLive, useSearchDetails } from '../hooks/useSearchDetails'
import { acceptSearch, ApiError, blockUser, endSearch, refuseSearch } from '../lib/api'
import { formatCountdown, PRECISION_LABEL } from '../lib/geo'
import { firstName } from '../lib/people'
import { unlockAudio } from '../lib/sound'
import { useSession } from '../session/useSession'
import styles from './search.module.css'
import ui from './ui.module.css'

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError && err.details ? err.details : fallback
}

/**
 * /demande/:id — côté personne cherchée.
 * En attente : accepter, refuser, bloquer. Active (acceptée ou automatique) :
 * « Tu es visible pour … », compte à rebours, « Arrêter ». Le partage de position
 * tourne aussi sur cet écran tant que la session est active.
 */
export default function Request() {
  const { sessionId } = useParams()
  const session = useSession()
  const userId = session.user?.id ?? null
  const navigate = useNavigate()
  const now = useNow()
  const { details, reload } = useSearchDetails(sessionId, userId)
  const { settings } = useMySettings(userId)
  const [busy, setBusy] = useState<'accept' | 'refuse' | 'stop' | 'block' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmBlock, setConfirmBlock] = useState(false)
  const [reporting, setReporting] = useState(false)

  const live = isLive(details, now)
  const active = live && details?.session.status === 'active'
  const sharing = useLiveSearch(sessionId, details?.session.expires_at, active, userId, details?.peer.id)

  if (details === undefined) return <PageSkeleton />
  if (details && details.role === 'requester') return <Navigate to={`/recherche/${details.session.id}`} replace />

  const run = async (kind: NonNullable<typeof busy>, action: () => Promise<unknown>, after: () => void, fallback: string) => {
    setBusy(kind)
    setError(null)
    try {
      await action()
      after()
    } catch (err) {
      setError(errorText(err, fallback))
      void reload()
    } finally {
      setBusy(null)
    }
  }

  if (!details || !live) {
    const status = details?.session.status
    return (
      <main className={styles.screen}>
        <h1 className={styles.title}>{status === 'refused' ? 'Demande refusée' : 'Cette recherche est terminée'}</h1>
        <p className={styles.text}>Plus aucune position n’est partagée.</p>
        <div className={styles.actions}>
          <Link to="/" className={`${ui.primary} ${ui.full}`}>
            Retour à l’accueil
          </Link>
        </div>
      </main>
    )
  }

  const name = firstName(details.peer.display_name)
  const avatar = (
    <span className={styles.ring}>
      <Avatar
        name={details.peer.display_name}
        color={details.peer.avatar_color}
        config={details.peer.avatar_config}
        onboarded={details.peer.onboarded}
        size="xxl"
      />
    </span>
  )
  const remaining = new Date(details.session.expires_at).getTime() - now
  const errorBlock = error && (
    <p className={ui.error} role="alert">
      {error}
    </p>
  )

  if (details.session.status === 'active') {
    return (
      <main className={styles.screen}>
        {avatar}
        <SignalOverlay
          signal={sharing.signal}
          name={name}
          flashEnabled={settings?.flash_enabled ?? true}
          soundEnabled={settings?.sound_enabled ?? true}
        />
        <h1 className={styles.title}>Tu es visible pour {name}</h1>
        <p className={styles.countdown} aria-label="Temps restant">
          {formatCountdown(remaining)}
        </p>
        <p className={styles.text}>
          {sharing.gps === 'idle'
            ? `${name} ne te voit pas encore : partage ta position.`
            : sharing.gps === 'denied'
              ? 'Ta position est bloquée : ouvre la carte pour voir comment l’autoriser.'
              : sharing.gps === 'unavailable'
                ? 'On n’arrive pas à te localiser. Nouvel essai automatique…'
                : sharing.sharedPrecision
                  ? `Position partagée : ${PRECISION_LABEL[sharing.sharedPrecision]}`
                  : 'Recherche de ta position…'}
        </p>
        {errorBlock}
        <div className={styles.actions}>
          {(sharing.gps === 'idle' || sharing.gps === 'unavailable') && (
            <button
              type="button"
              className={`${ui.primary} ${ui.full}`}
              onClick={() => {
                unlockAudio()
                sharing.start()
              }}
            >
              {sharing.gps === 'idle' ? 'Partager ma position' : 'Réessayer maintenant'}
            </button>
          )}
          <Link to={`/recherche/${details.session.id}`} className={`${sharing.gps === 'ok' ? ui.primary : ui.secondary} ${ui.full}`}>
            Voir la carte
          </Link>
          <button
            type="button"
            className={`${ui.secondary} ${ui.full}`}
            disabled={busy !== null}
            onClick={() =>
              void run(
                'stop',
                () => endSearch(details.session.id),
                () => {
                  sharing.stop()
                  navigate('/', { replace: true })
                },
                'Impossible d’arrêter pour le moment.',
              )
            }
          >
            {busy === 'stop' ? 'Arrêt…' : 'Arrêter'}
          </button>
        </div>
      </main>
    )
  }

  // En attente de ma réponse.
  const minutes = Math.min(settings?.session_minutes ?? 15, 60)
  return (
    <main className={styles.screen}>
      {avatar}
      <h1 className={styles.title}>{name} veut te retrouver</h1>
      <p className={styles.text}>
        Si tu acceptes, vous verrez vos positions pendant{' '}
        <span className={styles.strong}>{minutes === 60 ? '1 h' : `${minutes} min`}</span>. Tu peux arrêter à tout moment.
      </p>
      <span className={styles.pill}>Sans réponse, la demande expire dans {formatCountdown(remaining)}</span>
      {errorBlock}
      <div className={styles.actions}>
        <button
          type="button"
          className={`${ui.primary} ${ui.full}`}
          disabled={busy !== null}
          onClick={() =>
            void run(
              'accept',
              () => acceptSearch(details.session.id),
              () => navigate(`/recherche/${details.session.id}`, { replace: true }),
              'Impossible d’accepter pour le moment.',
            )
          }
        >
          {busy === 'accept' ? 'Acceptation…' : 'Accepter'}
        </button>
        <button
          type="button"
          className={`${ui.secondary} ${ui.full}`}
          disabled={busy !== null}
          onClick={() =>
            void run('refuse', () => refuseSearch(details.session.id), () => navigate('/', { replace: true }), 'Impossible de refuser pour le moment.')
          }
        >
          {busy === 'refuse' ? 'Refus…' : 'Refuser'}
        </button>
        {confirmBlock ? (
          <>
            <p className={styles.text}>
              Bloquer {name} ? Plus aucune recherche ni demande d’ami ne sera possible entre vous.
            </p>
            <button
              type="button"
              className={`${ui.danger} ${ui.full}`}
              disabled={busy !== null}
              onClick={() =>
                void run('block', () => blockUser(details.peer.id), () => navigate('/', { replace: true }), 'Impossible de bloquer pour le moment.')
              }
            >
              {busy === 'block' ? 'Blocage…' : `Bloquer ${name}`}
            </button>
            <button type="button" className={styles.link} onClick={() => setConfirmBlock(false)}>
              Annuler
            </button>
          </>
        ) : reporting ? (
          <ReportForm
            userId={details.peer.id}
            name={name}
            onCancel={() => setReporting(false)}
            onDone={(blocked) => (blocked ? navigate('/', { replace: true }) : setReporting(false))}
          />
        ) : (
          <span className={styles.inlineLinks}>
            <button type="button" className={`${styles.link} ${styles.danger}`} onClick={() => setConfirmBlock(true)}>
              Bloquer
            </button>
            <button type="button" className={styles.link} onClick={() => setReporting(true)}>
              Signaler
            </button>
          </span>
        )}
      </div>
    </main>
  )
}

import type { Upcoming } from '../lib/navigation'
import { maneuverText, navDistance, shortManeuver } from '../lib/navigation'
import { formatDistance, formatDuration } from '../lib/geo'
import { useNow } from '../hooks/useNow'
import styles from './NavigationHud.module.css'

/** Flèche de manœuvre (types openrouteservice). */
export function ManeuverIcon({ type, size = 40 }: { type: number; size?: number }) {
  const turn = <path d="M15 21v-7a4 4 0 0 0-4-4H5M8.5 6.5 5 10l3.5 3.5" />
  const straight = <path d="M12 21V4M6.5 9.5 12 4l5.5 5.5" />
  let shape = straight
  switch (type) {
    case 0:
      shape = turn
      break
    case 1:
      shape = <g transform="matrix(-1 0 0 1 24 0)">{turn}</g>
      break
    case 2:
      shape = <g transform="rotate(-35 12 12)">{turn}</g>
      break
    case 3:
      shape = <g transform="matrix(-1 0 0 1 24 0) rotate(-35 12 12)">{turn}</g>
      break
    case 4:
    case 12:
      shape = <g transform="rotate(-35 12 14)">{straight}</g>
      break
    case 5:
    case 13:
      shape = <g transform="rotate(35 12 14)">{straight}</g>
      break
    case 7:
    case 8:
      shape = (
        <>
          <circle cx="12" cy="11" r="4.5" />
          <path d="M12 21v-5.5M15.2 7.8 19 4M15.5 4H19v3.5" />
        </>
      )
      break
    case 9:
      shape = <path d="M8 21V9a4 4 0 0 1 8 0v6M12.5 11.5 16 15l3.5-3.5" />
      break
    case 10:
      shape = (
        <>
          <path d="M7 21V4" />
          <path d="M7 4h11l-2.5 4 2.5 4H7" />
        </>
      )
      break
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {shape}
    </svg>
  )
}

type Props = {
  upcoming: Upcoming | null
  remaining: { distance: number; duration: number } | null
  offRoute: boolean
  destination: string
  voice: boolean
  voiceAvailable: boolean
  onToggleVoice: () => void
  onQuit: () => void
  /** Écran allumé maintenu (Wake Lock). */
  screenLocked: boolean
}

/** Guidage façon GPS : prochaine manœuvre en haut, arrivée et commandes en bas. */
export function NavigationHud({ upcoming, remaining, offRoute, destination, voice, voiceAvailable, onToggleVoice, onQuit, screenLocked }: Props) {
  const now = useNow(15_000)
  const arrival = remaining ? new Date(now + remaining.duration * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : null

  return (
    <>
      <div className={`${styles.banner} ${offRoute ? styles.off : ''}`} role="status" aria-live="polite">
        {offRoute ? (
          <div className={styles.main}>
            <span className={styles.icon}>
              <ManeuverIcon type={9} />
            </span>
            <span className={styles.text}>
              <span className={styles.distance}>Hors itinéraire</span>
              <span className={styles.instruction}>Recalcul en cours…</span>
            </span>
          </div>
        ) : upcoming ? (
          <>
            <div className={styles.main}>
              <span className={styles.icon}>
                <ManeuverIcon type={upcoming.step.type} />
              </span>
              <span className={styles.text}>
                <span className={styles.distance}>{navDistance(upcoming.distance)}</span>
                <span className={styles.instruction}>{maneuverText(upcoming.step, destination)}</span>
              </span>
            </div>
            {upcoming.then && (
              <div className={styles.then}>
                Puis <ManeuverIcon type={upcoming.then.type} size={18} /> {shortManeuver(upcoming.then)}
              </div>
            )}
          </>
        ) : (
          <div className={styles.main}>
            <span className={styles.icon}>
              <ManeuverIcon type={6} />
            </span>
            <span className={styles.text}>
              <span className={styles.instruction}>Suis la ligne orange</span>
            </span>
          </div>
        )}
      </div>

      <div className={styles.bottom}>
        <span className={styles.eta}>
          <span className={styles.etaTime}>{arrival ? `Arrivée ${arrival}` : '—'}</span>
          <span className={styles.etaMeta}>
            {remaining ? `${formatDuration(remaining.duration)} · ${formatDistance(remaining.distance)}` : 'Calcul…'}
            {screenLocked && ' · écran allumé'}
          </span>
        </span>
        {voiceAvailable && (
          <button type="button" className={styles.round} onClick={onToggleVoice} aria-pressed={voice} aria-label={voice ? 'Couper la voix' : 'Activer la voix'}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 9v6h4l5 4V5L8 9H4Z" />
              {voice ? <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" /> : <path d="m17 9 5 6M22 9l-5 6" />}
            </svg>
          </button>
        )}
        <button type="button" className={styles.quit} onClick={onQuit}>
          Quitter
        </button>
      </div>
    </>
  )
}

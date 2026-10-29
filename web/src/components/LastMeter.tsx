import { useEffect, useState } from 'react'
import { useCompass } from '../hooks/useCompass'
import { bearingDegrees, type LatLng } from '../lib/geo'
import type { SignalKind } from '../lib/sessionChannel'
import { audioReady, beep, unlockAudio } from '../lib/sound'
import ui from '../pages/ui.module.css'
import styles from './LastMeter.module.css'

/** Sous 10 m : on propose « On s'est trouvés ! » en grand. */
const FOUND_PROMPT_M = 10
/** Envoi d'un flash ou d'une sonnerie : une fois toutes les 10 s au plus. */
const SIGNAL_COOLDOWN_MS = 10_000

type Props = {
  name: string
  me: LatLng
  peer: LatLng
  distance: number
  /** Incertitude combinée des deux positions (m). */
  uncertainty: number
  beepsEnabled: boolean
  onSignal: (kind: SignalKind) => void
  onFound: () => void
  foundBusy: boolean
  onClose: () => void
}

/** Intervalle entre deux bips : plus on est près, plus ça accélère (radar de recul). */
function beepPeriod(distance: number): number {
  return Math.round(Math.min(1500, Math.max(160, distance * 28)))
}

/** Le dernier mètre (moins de 50 m, niveau Précis) : boussole, bips, flash, sonnerie. */
export function LastMeter({ name, me, peer, distance, uncertainty, beepsEnabled, onSignal, onFound, foundBusy, onClose }: Props) {
  const compass = useCompass()
  const [soundOn, setSoundOn] = useState(() => beepsEnabled && audioReady())
  const [sent, setSent] = useState<SignalKind | null>(null)

  const period = beepPeriod(distance)

  // Bips (et vibration sur Android) au rythme de la distance.
  useEffect(() => {
    if (!beepsEnabled || !soundOn) return
    const timer = setInterval(() => {
      beep(distance < 10 ? 1320 : 990)
      navigator.vibrate?.(30)
    }, period)
    return () => clearInterval(timer)
  }, [beepsEnabled, soundOn, period, distance])

  // Réactive les boutons après le délai entre deux signaux.
  useEffect(() => {
    if (!sent) return
    const timer = setTimeout(() => setSent(null), SIGNAL_COOLDOWN_MS)
    return () => clearTimeout(timer)
  }, [sent])
  const cooling = sent !== null

  const send = (kind: SignalKind) => {
    onSignal(kind)
    setSent(kind)
  }

  const rotation = compass.heading === null ? null : (bearingDegrees(me, peer) - compass.heading + 360) % 360

  return (
    <div className={styles.screen} role="dialog" aria-label={`${name} est tout près`}>
      <header className={styles.header}>
        <h2 className={styles.title}>{name} est tout près !</h2>
        <button type="button" className={styles.close} onClick={onClose}>
          Carte
        </button>
      </header>

      <div className={styles.radar} style={{ ['--period' as string]: `${period}ms` }}>
        <span className={styles.pulse} aria-hidden="true" />
        {rotation !== null ? (
          <svg className={styles.arrow} viewBox="0 0 100 100" style={{ transform: `rotate(${rotation}deg)` }} aria-hidden="true">
            <path d="M50 6 L80 78 L50 62 L20 78 Z" />
          </svg>
        ) : (
          <span className={styles.compassHint}>
            {compass.status === 'needs-permission' ? (
              <button type="button" className={ui.small} onClick={() => void compass.enable()}>
                Activer la boussole
              </button>
            ) : compass.status === 'denied' ? (
              'Boussole refusée : fie-toi à la distance'
            ) : compass.status === 'unsupported' ? (
              'Pas de boussole sur cet appareil : fie-toi à la distance'
            ) : (
              'Boussole…'
            )}
          </span>
        )}
      </div>

      <p className={styles.distance} aria-live="polite">
        {Math.max(1, Math.round(distance))} m
      </p>
      <p className={styles.hint}>
        {rotation !== null ? 'Suis la flèche' : 'Distance mise à jour en direct'}
        {uncertainty >= 10 && ` · précision ± ${Math.round(uncertainty)} m`}
      </p>

      {distance < FOUND_PROMPT_M && (
        <div className={styles.foundPrompt}>
          <strong>Vous y êtes ?</strong>
          <button type="button" className={`${ui.primary} ${ui.full}`} onClick={onFound} disabled={foundBusy}>
            {foundBusy ? '…' : 'On s’est trouvés !'}
          </button>
        </div>
      )}

      <div className={styles.actions}>
        {beepsEnabled && !soundOn && (
          <button
            type="button"
            className={`${ui.secondary} ${ui.full}`}
            onClick={() => {
              if (unlockAudio()) setSoundOn(true)
            }}
          >
            Activer le son
          </button>
        )}
        <div className={styles.row}>
          <button type="button" className={ui.secondary} disabled={cooling} onClick={() => send('flash')}>
            {sent === 'flash' ? 'Flash envoyé' : 'Fais flasher son écran'}
          </button>
          <button type="button" className={ui.secondary} disabled={cooling} onClick={() => send('ring')}>
            {sent === 'ring' ? 'Ça sonne !' : 'Fais sonner son téléphone'}
          </button>
        </div>
        {distance >= FOUND_PROMPT_M && (
          <button type="button" className={`${ui.primary} ${ui.full}`} onClick={onFound} disabled={foundBusy}>
            {foundBusy ? '…' : 'On s’est trouvés !'}
          </button>
        )}
      </div>
    </div>
  )
}

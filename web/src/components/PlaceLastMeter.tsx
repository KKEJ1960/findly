import { useEffect, useState } from 'react'
import { useCompass } from '../hooks/useCompass'
import { bearingDegrees, type LatLng } from '../lib/geo'
import type { PlaceIconName } from '../lib/places'
import { audioReady, beep, unlockAudio } from '../lib/sound'
import ui from '../pages/ui.module.css'
import { Fanion } from './Fanion'
import styles from './LastMeter.module.css'

type Props = {
  name: string
  icon: PlaceIconName
  color: string
  me: LatLng
  target: LatLng
  distance: number
  accuracy: number
  beepsEnabled: boolean
  onClose: () => void
}

/** Plus on est près, plus les bips accélèrent (radar de recul). */
function beepPeriod(distance: number): number {
  return Math.round(Math.min(1500, Math.max(160, distance * 28)))
}

/**
 * Dernier mètre vers un lieu (moins de 50 m) : flèche-boussole, distance, bips.
 * Pas de flash ni de sonnerie : il n'y a personne en face.
 */
export function PlaceLastMeter({ name, icon, color, me, target, distance, accuracy, beepsEnabled, onClose }: Props) {
  const compass = useCompass()
  const [soundOn, setSoundOn] = useState(() => beepsEnabled && audioReady())
  const period = beepPeriod(distance)

  useEffect(() => {
    if (!beepsEnabled || !soundOn) return
    const timer = setInterval(() => {
      beep(distance < 15 ? 1320 : 990)
      navigator.vibrate?.(30)
    }, period)
    return () => clearInterval(timer)
  }, [beepsEnabled, soundOn, period, distance])

  const rotation = compass.heading === null ? null : (bearingDegrees(me, target) - compass.heading + 360) % 360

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
            ) : compass.status === 'waiting' ? (
              <Fanion icon={icon} color={color} size={64} />
            ) : compass.status === 'denied' ? (
              'Boussole refusée : fie-toi à la distance'
            ) : (
              'Pas de boussole sur cet appareil : fie-toi à la distance'
            )}
          </span>
        )}
      </div>

      <p className={styles.distance} aria-live="polite">
        {Math.max(1, Math.round(distance))} m
      </p>
      <p className={styles.hint}>
        {rotation !== null ? 'Suis la flèche' : 'Distance mise à jour en direct'}
        {accuracy >= 10 && ` · précision ± ${Math.round(accuracy)} m`}
      </p>

      <div className={styles.actions}>
        {beepsEnabled && !soundOn && (
          <button
            type="button"
            className={`${ui.secondary} ${ui.full}`}
            onClick={() => {
              if (unlockAudio()) setSoundOn(true)
            }}
          >
            Activer les bips
          </button>
        )}
      </div>
    </div>
  )
}

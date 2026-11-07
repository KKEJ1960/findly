import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useBadges } from '../hooks/useBadges'
import { useMySettings } from '../hooks/useMySettings'
import type { Badge } from '../lib/fun'
import { buzz, fanfare } from '../lib/sound'
import ui from '../pages/ui.module.css'
import styles from './Badges.module.css'

/** Médaillon d'un badge (grisé tant qu'il n'est pas gagné). */
export function BadgeMedal({ badge, size = 72 }: { badge: Badge; size?: number }) {
  return (
    <span
      className={`${styles.medal} ${badge.unlocked ? '' : styles.locked}`}
      style={{ width: size, height: size, ['--c' as string]: badge.color, fontSize: size * 0.38 }}
      aria-hidden="true"
    >
      <span className={styles.medalInner}>{badge.unlocked ? badge.glyph : '?'}</span>
    </span>
  )
}

/** « Badge débloqué ! » : médaillon qui apparaît en tournant, confettis, fanfare. */
function BadgeUnlocked({ badge, onClose, soundOn }: { badge: Badge; onClose: () => void; soundOn: boolean }) {
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  }, [onClose])
  // Une seule fanfare par badge, fermeture automatique après 4,5 s.
  useEffect(() => {
    if (soundOn) fanfare()
    buzz([30, 50, 30, 50, 80])
    const timer = setTimeout(() => close.current(), 4500)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une fois par badge
  }, [badge.id])

  return (
    <div className={styles.unlock} role="dialog" aria-modal="true" aria-labelledby="badge-unlocked" onClick={onClose}>
      <div className={styles.unlockCard} style={{ ['--c' as string]: badge.color }} onClick={(e) => e.stopPropagation()}>
        <div className={styles.confetti} aria-hidden="true">
          {Array.from({ length: 14 }, (_, i) => (
            <span key={i} style={{ ['--i' as string]: i }} />
          ))}
        </div>
        <BadgeMedal badge={badge} size={112} />
        <p className={styles.unlockKicker}>Badge débloqué !</p>
        <h2 id="badge-unlocked" className={styles.unlockTitle}>
          {badge.title}
        </h2>
        <p className={styles.unlockText}>{badge.description}</p>
        <div className={styles.unlockActions}>
          <button type="button" className={ui.primary} onClick={onClose}>
            Trop bien !
          </button>
          <Link to="/trophees" className={ui.secondary}>
            Mes trophées
          </Link>
        </div>
      </div>
    </div>
  )
}

/** Fête les badges gagnés depuis la dernière fois, un par un. */
export function BadgeWatcher({ userId, refreshKey = 0, delay = 0 }: { userId: string | null; refreshKey?: number; delay?: number }) {
  const { fresh, refresh, acknowledge } = useBadges(userId)
  const { settings } = useMySettings(userId)
  useEffect(() => {
    if (refreshKey) void refresh()
  }, [refreshKey, refresh])
  const [waited, setWaited] = useState(delay === 0)
  useEffect(() => {
    if (delay === 0) return
    const timer = setTimeout(() => setWaited(true), delay)
    return () => clearTimeout(timer)
  }, [delay])
  const current = fresh[0]
  if (!current || !waited) return null
  return <BadgeUnlocked key={current.id} badge={current} soundOn={settings?.sound_enabled ?? true} onClose={() => acknowledge(current.id)} />
}

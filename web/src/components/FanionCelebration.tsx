import type { ReactNode } from 'react'
import type { PlaceIconName } from '../lib/places'
import { Fanion, type Topper } from './Fanion'
import styles from './FanionCelebration.module.css'

type Props = {
  icon: PlaceIconName
  color: string
  title: string
  subtitle?: ReactNode
  children?: ReactNode
  topper?: Topper
  /** Tampon de passeport qui s'écrase sur l'écran (« Tu y es ! »). */
  stamp?: { top: string; bottom: string } | null
}

/**
 * Le fanion tombe, se plante avec un rebond et fait une onde au sol ; à l'arrivée,
 * un tampon de passeport s'écrase (« CLAC ! »). prefers-reduced-motion : sans mouvement.
 */
export function FanionCelebration({ icon, color, title, subtitle, children, topper = null, stamp = null }: Props) {
  return (
    <div className={styles.screen} role="dialog" aria-modal="true" aria-labelledby="celebration-title" style={{ ['--c' as string]: color }}>
      <div className={`${styles.stage} ${stamp ? styles.shake : ''}`} aria-hidden="true">
        <span className={styles.wave} />
        <span className={`${styles.wave} ${styles.late}`} />
        <span className={styles.ground} />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <span key={i} className={styles.spark} style={{ ['--i' as string]: i }} />
        ))}
        <Fanion icon={icon} color={color} size={120} className={styles.fanion} topper={topper} />
        {stamp && (
          <span className={styles.stamp}>
            <svg viewBox="0 0 120 120" width="132" height="132">
              <defs>
                <path id="stamp-top" d="M20 60 a40 40 0 0 1 80 0" />
                <path id="stamp-bottom" d="M16 60 a44 44 0 0 0 88 0" />
              </defs>
              <circle cx="60" cy="60" r="56" fill="none" stroke="currentColor" strokeWidth="5" strokeDasharray="2 0" />
              <circle cx="60" cy="60" r="47" fill="none" stroke="currentColor" strokeWidth="2" />
              <text className={styles.stampArc}>
                <textPath href="#stamp-top" startOffset="50%" textAnchor="middle">
                  {stamp.top}
                </textPath>
              </text>
              <text x="60" y="68" textAnchor="middle" className={styles.stampMain}>
                VISITÉ
              </text>
              <text className={styles.stampArc}>
                <textPath href="#stamp-bottom" startOffset="50%" textAnchor="middle">
                  {stamp.bottom}
                </textPath>
              </text>
            </svg>
          </span>
        )}
      </div>
      <h2 id="celebration-title" className={styles.title} aria-live="assertive">
        {title}
      </h2>
      {subtitle && <div className={styles.subtitle}>{subtitle}</div>}
      {children && <div className={styles.actions}>{children}</div>}
    </div>
  )
}

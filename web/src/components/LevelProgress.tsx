import { levelHint, placeLevel } from '../lib/fun'
import styles from './LevelProgress.module.css'

const LEVEL_GLYPH = { plante: '⚑', decouvert: '◆', habitue: '★', chezmoi: '♛' } as const

/** Niveau d'un lieu : Planté → Découvert → Habitué → Chez moi, avec la jauge vers le suivant. */
export function LevelProgress({ visits, color }: { visits: number; color: string }) {
  const level = placeLevel(visits)
  return (
    <div className={styles.level} style={{ ['--c' as string]: color }}>
      <span className={styles.badge} aria-hidden="true">
        {LEVEL_GLYPH[level.key]}
      </span>
      <span className={styles.body}>
        <span className={styles.row}>
          <strong>{level.label}</strong>
          <span className={styles.count}>
            {visits} visite{visits > 1 ? 's' : ''}
          </span>
        </span>
        <span
          className={styles.bar}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(level.progress * 100)}
          aria-label="Progression vers le niveau suivant"
        >
          <span style={{ width: `${Math.max(4, level.progress * 100)}%` }} />
        </span>
        <span className={styles.hint}>{levelHint(visits)}</span>
      </span>
    </div>
  )
}

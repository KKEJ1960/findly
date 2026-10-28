import { Skeleton } from './Skeleton'
import styles from './PageSkeleton.module.css'

/** Écran de chargement d'une page chargée en différé (en-tête + blocs). */
export function PageSkeleton({ label = 'Chargement' }: { label?: string }) {
  return (
    <div className={styles.page} aria-busy="true" aria-label={label}>
      <div className={styles.header}>
        <Skeleton width={44} height={44} round />
        <Skeleton width="45%" height={26} />
      </div>
      <div className={styles.body}>
        <Skeleton height={56} className={styles.block} />
        <Skeleton height={140} className={styles.block} />
        <Skeleton height={140} className={styles.block} />
      </div>
    </div>
  )
}

/** Chargement du créateur d'avatar : aperçu rond, onglets, grille. */
export function CreatorSkeleton() {
  return (
    <div className={styles.page} aria-busy="true" aria-label="Chargement du créateur d’avatar">
      <div className={styles.center}>
        <Skeleton width={140} height={140} round />
      </div>
      <div className={styles.body}>
        <Skeleton height={44} className={styles.block} />
        <div className={styles.grid}>
          {Array.from({ length: 12 }, (_, i) => (
            <Skeleton key={i} width={56} height={56} round />
          ))}
        </div>
      </div>
    </div>
  )
}

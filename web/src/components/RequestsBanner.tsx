import { Link } from 'react-router'
import { ChevronRightIcon, TargetIcon } from './icons'
import styles from './RequestsBanner.module.css'

/** Carte « demandes reçues » ; n'affiche rien s'il n'y en a pas. */
export function RequestsBanner({ count, className = '' }: { count: number; className?: string }) {
  if (count <= 0) return null
  const label = count === 1 ? '1 demande reçue' : `${count} demandes reçues`

  return (
    <Link to="/demandes" className={`${styles.card} ${className}`}>
      <span className={styles.icon}>
        <TargetIcon size={22} />
      </span>
      <span className={styles.text}>
        <span className={styles.title}>{label}</span>
        <span className={styles.subtitle}>Un pote te cherche !</span>
      </span>
      <ChevronRightIcon size={22} className={styles.chevron} />
    </Link>
  )
}

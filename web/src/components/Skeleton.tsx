import type { CSSProperties } from 'react'
import styles from './Skeleton.module.css'

type Props = {
  width?: CSSProperties['width']
  height?: CSSProperties['height']
  round?: boolean
  className?: string
}

/** Bloc de chargement (pulsation d'opacité, sans dégradé). */
export function Skeleton({ width = '100%', height = 16, round = false, className = '' }: Props) {
  return (
    <span
      className={`${styles.skeleton} ${round ? styles.round : ''} ${className}`}
      style={{ width, height }}
      aria-hidden="true"
    />
  )
}

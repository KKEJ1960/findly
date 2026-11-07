import { useEffect } from 'react'
import styles from './Celebrate.module.css'

/** Petite récompense cartoon (mascotte + tampon), qui disparaît toute seule. */
export function Celebrate({ text, onDone }: { text: string; onDone: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onDone, 2600)
    return () => clearTimeout(timer)
  }, [onDone])

  return (
    <div className={styles.overlay} role="status" onClick={onDone}>
      <div className={styles.card}>
        <img src="/mascotte.webp" alt="" className={styles.mascot} width={110} height={110} />
        <span className={styles.stamp}>{text}</span>
      </div>
    </div>
  )
}

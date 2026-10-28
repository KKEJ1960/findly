import { Illustration } from '../../components/Illustration'
import styles from './Scene.module.css'

/**
 * Scène d'affiche de l'onboarding : disque orange en aplat, ondes radar, personnage posé
 * sur le disque et Blip qui flotte. `mini` : petit disque avec Blip seul (étapes 2 et 3).
 */
export function Scene({ mini = false }: { mini?: boolean }) {
  if (mini) {
    return (
      <div className={styles.mini} aria-hidden="true">
        <span className={styles.miniDisc} />
        <Illustration name="blip" className={styles.miniBlip} width={64} height={68} />
      </div>
    )
  }

  return (
    <div className={styles.scene} aria-hidden="true">
      {/* SVG « meet » : le disque prend la plus petite des deux dimensions, centré et calé en bas. */}
      <svg className={styles.discArea} viewBox="0 0 100 100" preserveAspectRatio="xMidYMax meet">
        <circle className={`${styles.ring} ${styles.ring1}`} cx="50" cy="50" r="50" />
        <circle className={`${styles.ring} ${styles.ring2}`} cx="50" cy="50" r="50" />
        <circle className={`${styles.ring} ${styles.ring3}`} cx="50" cy="50" r="50" />
        <circle className={styles.disc} cx="50" cy="50" r="50" />
      </svg>
      <span className={styles.contactShadow} />
      <Illustration name="personnage" className={styles.character} width={285} height={600} />
      <Illustration name="blip" className={styles.blip} width={76} height={80} />
    </div>
  )
}

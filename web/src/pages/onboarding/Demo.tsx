import { NavigationIcon } from '../../components/icons'
import { DEMO_AVATARS, renderAvatar } from '../../lib/avatar'
import styles from './Demo.module.css'

const STORIES = [
  // Avatars fixes, faits avec le créateur (lib/avatar.ts).
  { avatar: renderAvatar(DEMO_AVATARS.emmanuel), color: '#8FB8FF', name: 'Emmanuel', seen: 'Il te voit !', distance: '12 m' },
  { avatar: renderAvatar(DEMO_AVATARS.rose), color: '#F2C94C', name: 'Rose', seen: 'Elle te voit !', distance: '8 m' },
] as const

/**
 * Deux petites histoires de 6 s qui alternent : notification « … te cherche »,
 * appui sur « Je me montre », flash « … te voit ! », puis la distance s'allume.
 * Purement décorative : un résumé textuel la remplace pour les lecteurs d'écran.
 */
export function Demo() {
  return (
    <div className={styles.demo}>
      <p className="sr-only">
        Comment ça marche : tu cherches ton pote, il accepte de se montrer, et vous vous retrouvez.
      </p>

      <div aria-hidden="true">
        <div className={styles.card}>
          {STORIES.map((story, index) => (
            <div key={story.name} className={`${styles.story} ${index === 0 ? styles.storyA : styles.storyB}`}>
              <div className={styles.notification}>
                <span className={styles.avatar} style={{ background: story.color }}>
                  <img src={story.avatar} alt="" className={styles.avatarImage} draggable={false} />
                </span>
                <span className={styles.text}>
                  <span className={styles.title}>{story.name} te cherche</span>
                  <span className={styles.time}>À l’instant</span>
                </span>
                <span className={styles.button}>Je me montre</span>
              </div>

              <div className={styles.distance}>
                <NavigationIcon size={16} className={styles.arrow} />
                <span>{story.distance}</span>
              </div>

              <div className={styles.flash}>{story.seen}</div>
            </div>
          ))}
        </div>

        <ol className={styles.steps}>
          <li className={`${styles.step} ${styles.step1}`}>1 · Tu le cherches</li>
          <li className={`${styles.step} ${styles.step2}`}>2 · Il accepte</li>
          <li className={`${styles.step} ${styles.step3}`}>3 · Vous vous trouvez</li>
        </ol>
      </div>
    </div>
  )
}

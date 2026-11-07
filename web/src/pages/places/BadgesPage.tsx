import { BadgeMedal } from '../../components/Badges'
import { PageHeader } from '../../components/PageHeader'
import { Skeleton } from '../../components/Skeleton'
import { useBadges } from '../../hooks/useBadges'
import { useSession } from '../../session/useSession'
import ui from '../ui.module.css'
import styles from './badges.module.css'

/** /lieux/badges : la collection de badges. */
export default function BadgesPage() {
  const session = useSession()
  const { badges } = useBadges(session.user?.id ?? null)
  const won = badges?.filter((b) => b.unlocked).length ?? 0

  return (
    <div className={ui.page}>
      <PageHeader title="Mes badges" backTo="/lieux" />
      <main className={`${ui.content} ${styles.content}`}>
        {badges && (
          <div className={styles.summary}>
            <strong>
              {won} / {badges.length}
            </strong>
            <span>badges gagnés</span>
            <span className={styles.bar} aria-hidden="true">
              <span style={{ width: `${(won / Math.max(1, badges.length)) * 100}%` }} />
            </span>
          </div>
        )}
        <ul className={styles.grid}>
          {badges === null
            ? [0, 1, 2, 3, 4, 5].map((i) => (
                <li key={i}>
                  <Skeleton height={170} />
                </li>
              ))
            : [...badges]
                .sort((a, b) => Number(b.unlocked) - Number(a.unlocked))
                .map((b) => (
                  <li key={b.id} className={`${styles.card} ${b.unlocked ? styles.won : ''}`} style={{ ['--c' as string]: b.color }}>
                    <BadgeMedal badge={b} size={64} />
                    <span className={styles.title}>{b.title}</span>
                    <span className={styles.description}>{b.description}</span>
                    {!b.unlocked && b.progress.goal > 1 && (
                      <span className={styles.progress} aria-label={`${b.progress.value} sur ${b.progress.goal}`}>
                        <span className={styles.bar}>
                          <span style={{ width: `${(b.progress.value / b.progress.goal) * 100}%` }} />
                        </span>
                        {b.progress.value}/{b.progress.goal}
                      </span>
                    )}
                  </li>
                ))}
        </ul>
      </main>
    </div>
  )
}

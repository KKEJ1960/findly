import { Link } from 'react-router'
import type { Friend } from '../lib/api'
import { firstName } from '../lib/people'
import ui from '../pages/ui.module.css'
import { Avatar } from './Avatar'
import styles from './FriendsPanel.module.css'
import { Skeleton } from './Skeleton'

/** Accueil sur ordinateur : la liste complète des potes, à droite. */
export function FriendsPanel({ friends, onPick, className = '' }: { friends: Friend[] | null; onPick: (friend: Friend) => void; className?: string }) {
  return (
    <section className={`${styles.panel} ${className}`} aria-labelledby="friends-panel-title">
      <div className={styles.heading}>
        <h2 id="friends-panel-title" className={styles.title}>
          Mes potes{friends?.length ? <span className={styles.count}> · {friends.length}</span> : null}
        </h2>
        <Link to="/ajouter" className={ui.secondary}>
          Ajouter
        </Link>
      </div>

      {friends === null ? (
        <div className={styles.list} aria-busy="true">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} height={72} />
          ))}
        </div>
      ) : friends.length === 0 ? (
        <p className={ui.empty}>Ajoute ton premier pote pour pouvoir le retrouver.</p>
      ) : (
        <ul className={styles.list}>
          {friends.map((friend) => (
            <li key={friend.id} className={styles.row}>
              <Avatar name={friend.display_name} color={friend.avatar_color} config={friend.avatar_config} onboarded={friend.onboarded} size="md" />
              <span className={styles.text}>
                <span className={styles.name}>{firstName(friend.display_name)}</span>
                <span className={styles.metaLine}>
                  <span className={styles.meta}>{friend.username ? `@${friend.username}` : 'Sur Findly'}</span>
                  {(friend.foundCount ?? 0) > 0 && <span className={styles.pill}>Retrouvés {friend.foundCount} fois</span>}
                </span>
              </span>
              <button type="button" className={ui.small} onClick={() => onPick(friend)} aria-label={`Chercher ${friend.display_name}`}>
                Chercher
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

import { Link } from 'react-router'
import type { Friend } from '../lib/api'
import { firstName } from '../lib/people'
import { Avatar } from './Avatar'
import styles from './FriendsRow.module.css'
import { PlusIcon } from './icons'
import { Illustration } from './Illustration'
import { Skeleton } from './Skeleton'

type Props = {
  friends: Friend[] | null // null = chargement
  onPick: (friend: Friend) => void
}

/** « Mes potes » : rangée horizontale ; appuyer sur un pote propose de le rechercher. */
export function FriendsRow({ friends, onPick }: Props) {
  return (
    <section className={styles.section} aria-labelledby="friends-title">
      <div className={styles.heading}>
        <h2 id="friends-title" className={styles.title}>
          Mes potes
        </h2>
        {friends?.length ? (
          <Link to="/amis" className={styles.seeAll}>
            Tout voir
          </Link>
        ) : null}
      </div>

      {friends === null ? (
        <div className={styles.row} aria-busy="true" aria-label="Chargement des potes">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={styles.item}>
              <Skeleton width={56} height={56} round />
              <Skeleton width={48} height={12} />
            </div>
          ))}
        </div>
      ) : friends.length === 0 ? (
        <div className={styles.empty}>
          <Illustration name="empty-friends" className={styles.emptyImage} width={180} height={180} />
          <p className={styles.emptyText}>Tu n’as pas encore de pote ?</p>
        </div>
      ) : (
        <ul className={styles.row}>
          {friends.map((friend) => (
            <li key={friend.id}>
              <button
                type="button"
                className={styles.item}
                onClick={() => onPick(friend)}
                aria-label={`Rechercher ${friend.display_name}`}
              >
                <Avatar
                  name={friend.display_name}
                  color={friend.avatar_color}
                  config={friend.avatar_config}
                  onboarded={friend.onboarded}
                />
                <span className={styles.name}>{firstName(friend.display_name)}</span>
                <span className={styles.meta}>Sur Findly</span>
              </button>
            </li>
          ))}
          <li>
            <Link to="/ajouter" className={styles.item}>
              <span className={styles.addCircle}>
                <PlusIcon size={24} />
              </span>
              <span className={styles.name}>Ajouter</span>
            </Link>
          </li>
        </ul>
      )}
    </section>
  )
}

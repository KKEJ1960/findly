import { NavLink } from 'react-router'
import { useFriendRequestCount } from '../hooks/useFriendRequestCount'
import styles from './BottomNav.module.css'
import { FlagIcon, FriendsIcon, HomeIcon, PlusIcon, ProfileIcon } from './icons'

const tabClass = ({ isActive }: { isActive: boolean }) => `${styles.tab} ${isActive ? styles.active : ''}`

/** Barre de navigation flottante en bas de l'écran. */
export function BottomNav() {
  const requestCount = useFriendRequestCount()

  return (
    <nav className={styles.nav} aria-label="Navigation principale">
      <NavLink to="/" end className={tabClass}>
        <HomeIcon />
        <span>Accueil</span>
      </NavLink>
      <NavLink
        to="/amis"
        className={tabClass}
        aria-label={requestCount > 0 ? `Amis, ${requestCount} demande${requestCount > 1 ? 's' : ''} en attente` : undefined}
      >
        <span className={styles.iconWrap}>
          <FriendsIcon />
          {requestCount > 0 && <span className={styles.badge} aria-hidden="true" />}
        </span>
        <span>Amis</span>
      </NavLink>
      <NavLink to="/ajouter" className={styles.add} aria-label="Ajouter un pote">
        <PlusIcon size={28} />
      </NavLink>
      <NavLink to="/lieux" className={tabClass}>
        <FlagIcon />
        <span>Lieux</span>
      </NavLink>
      <NavLink to="/profil" className={tabClass}>
        <ProfileIcon />
        <span>Profil</span>
      </NavLink>
    </nav>
  )
}

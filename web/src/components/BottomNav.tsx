import { NavLink } from 'react-router'
import { useFriendRequestCount } from '../hooks/useFriendRequestCount'
import { useUnseen } from '../realtime/unseenContext'
import styles from './BottomNav.module.css'
import { FlagIcon, FriendsIcon, HomeIcon, PlusIcon, ProfileIcon } from './icons'

const tabClass = ({ isActive }: { isActive: boolean }) => `${styles.tab} ${isActive ? styles.active : ''}`

/** Barre de navigation flottante en bas de l'écran. */
/** Pastille chiffrée (« 3 », « 9+ ») sur l'icône d'un onglet. */
function Count({ n }: { n: number }) {
  if (n <= 0) return null
  return (
    <span className={styles.count} aria-hidden="true">
      {n > 9 ? '9+' : n}
    </span>
  )
}

const label = (tab: string, n: number) => (n > 0 ? `${tab}, ${n} nouveauté${n > 1 ? 's' : ''}` : undefined)

export function BottomNav() {
  const requestCount = useFriendRequestCount()
  const { byTab } = useUnseen()
  // Amis : les demandes en attente, ou les nouveautés si elles sont plus nombreuses.
  const friends = Math.max(requestCount, byTab.friends)

  return (
    <nav className={styles.nav} aria-label="Navigation principale">
      <NavLink to="/" end className={tabClass} aria-label={label('Accueil', byTab.home)}>
        <span className={styles.iconWrap}>
          <HomeIcon />
          <Count n={byTab.home} />
        </span>
        <span>Accueil</span>
      </NavLink>
      <NavLink
        to="/amis"
        className={tabClass}
        aria-label={label('Amis', friends)}
      >
        <span className={styles.iconWrap}>
          <FriendsIcon />
          <Count n={friends} />
        </span>
        <span>Amis</span>
      </NavLink>
      <NavLink to="/ajouter" className={styles.add} aria-label="Ajouter un pote">
        <PlusIcon size={28} />
      </NavLink>
      <NavLink to="/lieux" className={tabClass} aria-label={label('Lieux', byTab.places)}>
        <span className={styles.iconWrap}>
          <FlagIcon />
          <Count n={byTab.places} />
        </span>
        <span>Lieux</span>
      </NavLink>
      <NavLink to="/profil" className={tabClass}>
        <ProfileIcon />
        <span>Profil</span>
      </NavLink>
    </nav>
  )
}

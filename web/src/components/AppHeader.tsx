import { Link } from 'react-router'
import { useSession } from '../session/useSession'
import { Avatar } from './Avatar'
import styles from './AppHeader.module.css'
import { PinIcon } from './icons'
import { Skeleton } from './Skeleton'

export function AppHeader() {
  const session = useSession()

  return (
    <header className={styles.header}>
      <Link to="/" className={styles.logo} aria-label="Findly, accueil">
        <PinIcon size={22} className={styles.pin} />
        <span aria-hidden="true">Findly</span>
      </Link>

      {session.status === 'ready' ? (
        <Link to="/profil" className={styles.profile} aria-label={`Mon profil (${session.profile.display_name})`}>
          <Avatar
            name={session.profile.display_name}
            color={session.profile.avatar_color}
            config={session.profile.avatar_config}
            onboarded={session.profile.onboarded}
            size="sm"
            me
          />
        </Link>
      ) : (
        <Skeleton width={40} height={40} round />
      )}
    </header>
  )
}

import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink } from 'react-router'
import { useFriendRequestCount } from '../hooks/useFriendRequestCount'
import { useSession } from '../session/useSession'
import { Avatar } from './Avatar'
import styles from './AppFrame.module.css'
import { CloseIcon, FriendsIcon, HomeIcon, PinIcon, PlusIcon, ProfileIcon, SettingsIcon } from './icons'
import { Illustration } from './Illustration'
import { QrCode } from './QrCode'

const DESKTOP_BANNER_KEY = 'findly:desktop-banner-dismissed'

function readDismissed(): boolean {
  try {
    return localStorage.getItem(DESKTOP_BANNER_KEY) === '1'
  } catch {
    return false
  }
}

/** Ordinateur uniquement (masqué en CSS en dessous) : Findly est fait pour le téléphone. */
function DesktopPhoneBanner() {
  const [dismissed, setDismissed] = useState(readDismissed)
  if (dismissed) return null
  const close = () => {
    setDismissed(true)
    try {
      localStorage.setItem(DESKTOP_BANNER_KEY, '1')
    } catch {
      // stockage indisponible : le bandeau reviendra au prochain chargement
    }
  }
  return (
    <aside className={styles.phoneBanner} aria-label="Installer Findly sur ton téléphone">
      <QrCode url={window.location.origin} size={64} label="QR code de l’adresse de Findly" />
      <p>
        <strong>Findly est fait pour ton téléphone</strong>
        <span>Scanne pour l’installer</span>
      </p>
      <button type="button" className={styles.bannerClose} onClick={close} aria-label="Masquer">
        <CloseIcon size={18} />
      </button>
    </aside>
  )
}

const navClass = ({ isActive }: { isActive: boolean }) => `${styles.navLink} ${isActive ? styles.active : ''}`

/** Barre latérale (tablette : icônes ; ordinateur : icônes et libellés). Masquée sur mobile. */
function SideNav() {
  const session = useSession()
  const requestCount = useFriendRequestCount()
  const me = session.status === 'ready' ? session.profile : null

  return (
    <nav className={styles.sideNav} aria-label="Navigation principale">
      <Link to="/" className={styles.logo} aria-label="Findly, accueil">
        <PinIcon size={24} className={styles.logoPin} />
        <span className={styles.label}>Findly</span>
      </Link>
      <NavLink to="/" end className={navClass} title="Accueil">
        <HomeIcon />
        <span className={styles.label}>Accueil</span>
      </NavLink>
      <NavLink to="/amis" end className={navClass} title="Amis">
        <span className={styles.iconWrap}>
          <FriendsIcon />
          {requestCount > 0 && <span className={styles.badge} aria-hidden="true" />}
        </span>
        <span className={styles.label}>
          Amis{requestCount > 0 && <span className="sr-only">, {requestCount} demande{requestCount > 1 ? 's' : ''} en attente</span>}
        </span>
      </NavLink>
      <NavLink to="/ajouter" className={navClass} title="Ajouter un pote">
        <PlusIcon />
        <span className={styles.label}>Ajouter</span>
      </NavLink>
      <NavLink to="/profil" end className={navClass} title="Profil">
        <ProfileIcon />
        <span className={styles.label}>Profil</span>
      </NavLink>
      <NavLink to="/parametres" className={navClass} title="Paramètres">
        <SettingsIcon />
        <span className={styles.label}>Paramètres</span>
      </NavLink>

      {me && (
        <Link to="/profil" className={styles.me} title={me.display_name}>
          <Avatar name={me.display_name} color={me.avatar_color} config={me.avatar_config} onboarded={me.onboarded} size="sm" me />
          <span className={styles.label}>
            <span className={styles.meName}>{me.display_name}</span>
            {me.username && <span className={styles.meUser}>@{me.username}</span>}
          </span>
        </Link>
      )}
    </nav>
  )
}

/**
 * Cadre commun. Mobile : rien ne change (colonne de 480 px).
 * Tablette / ordinateur : barre latérale (pages de l'app), ou écran partagé
 * (illustration sur le disque orange à gauche) pour l'onboarding et la connexion.
 */
export function AppFrame({ withNav, children }: { withNav: boolean; children: ReactNode }) {
  // Les éléments en position fixe (carte, dernier mètre…) se décalent de la barre latérale.
  useEffect(() => {
    document.documentElement.dataset.nav = withNav ? 'on' : 'off'
  }, [withNav])

  return (
    <div className={`${styles.frame} ${withNav ? styles.withNav : styles.split}`}>
      {withNav ? (
        <SideNav />
      ) : (
        <div className={styles.art} aria-hidden="true">
          <span className={styles.artDisc} />
          <Illustration name="welcome" className={styles.artImage} width={520} height={520} />
        </div>
      )}
      <div className={styles.main}>
        <DesktopPhoneBanner />
        {children}
      </div>
    </div>
  )
}

import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink } from 'react-router'
import { useFriendRequestCount } from '../hooks/useFriendRequestCount'
import { useSession } from '../session/useSession'
import { Avatar } from './Avatar'
import styles from './AppFrame.module.css'
import { FlagIcon, FriendsIcon, HomeIcon, PhoneIcon, PinIcon, PlusIcon, ProfileIcon, SettingsIcon } from './icons'
import { Illustration } from './Illustration'
import { QrCode } from './QrCode'
import { Sheet } from './Sheet'

/** Bas de la barre latérale : installer Findly sur son téléphone (QR code et étapes). */
function InstallPhone() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={styles.install} onClick={() => setOpen(true)} title="Installer sur mon téléphone">
        <PhoneIcon />
        <span className={styles.label}>Installer sur mon téléphone</span>
      </button>
      <Sheet open={open} title="Findly sur ton téléphone" onClose={() => setOpen(false)}>
        <div className={styles.installBody}>
          <QrCode url={window.location.origin} size={180} label="QR code de l’adresse de Findly" />
          <p className={styles.installLead}>Scanne ce code avec l’appareil photo de ton téléphone, puis :</p>
          <div className={styles.installSteps}>
            <section>
              <h3>iPhone</h3>
              <ol>
                <li>Ouvre le lien dans <b>Safari</b>.</li>
                <li>
                  Touche <b>Partager</b>, puis <b>Sur l’écran d’accueil</b>.
                </li>
                <li>
                  Touche <b>Ajouter</b>, puis ouvre Findly depuis l’icône.
                </li>
              </ol>
            </section>
            <section>
              <h3>Android</h3>
              <ol>
                <li>Ouvre le lien dans <b>Chrome</b>.</li>
                <li>
                  Menu <b>⋮</b> › <b>Installer l’application</b>.
                </li>
                <li>Ouvre Findly depuis l’icône.</li>
              </ol>
            </section>
          </div>
        </div>
      </Sheet>
    </>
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
      <NavLink to="/lieux" className={navClass} title="Mes lieux">
        <FlagIcon />
        <span className={styles.label}>Lieux</span>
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

      <InstallPhone />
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
      <div className={styles.main}>{children}</div>
    </div>
  )
}

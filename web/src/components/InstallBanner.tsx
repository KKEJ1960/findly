import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { iosNeedsInstall } from '../lib/push'
import { CloseIcon } from './icons'
import styles from './InstallBanner.module.css'

const DISMISSED_KEY = 'findly:install-banner-dismissed'

function wasDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * iPhone, Findly ouvert dans Safari (pas depuis l'écran d'accueil) : sans installation,
 * pas de notifications push, et une localisation moins fiable.
 */
export function InstallBanner() {
  const { pathname } = useLocation()
  const [dismissed, setDismissed] = useState(wasDismissed)

  if (dismissed || !iosNeedsInstall() || pathname === '/installer-ios') return null

  const dismiss = () => {
    setDismissed(true)
    try {
      localStorage.setItem(DISMISSED_KEY, '1')
    } catch {
      // stockage indisponible : le bandeau reviendra au prochain lancement
    }
  }

  return (
    <div className={styles.banner}>
      <Link to="/installer-ios" className={styles.link}>
        Installe Findly sur ton écran d’accueil pour les notifications et une meilleure localisation
        <span className={styles.cta}>Voir comment ›</span>
      </Link>
      <button type="button" className={styles.close} onClick={dismiss} aria-label="Masquer">
        <CloseIcon size={18} />
      </button>
    </div>
  )
}

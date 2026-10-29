import { useMemo } from 'react'
import { renderAvatar, sanitizeAvatarConfig } from '../lib/avatar'
import { initials } from '../lib/people'
import styles from './Avatar.module.css'
import { ProfileIcon } from './icons'

type Props = {
  name: string
  /** profiles.avatar_color (une des 5 couleurs autorisées en base) : fond du cercle. */
  color: string
  /** profiles.avatar_config : avatar du créateur, prioritaire (validé avant le rendu). */
  config?: unknown
  /** profiles.onboarded : sans avatar créé, une icône de profil remplace les initiales tant que false. */
  onboarded: boolean
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'xxl'
}

const ICON_SIZE = { sm: 22, md: 28, lg: 32, xl: 44, xxl: 64 } as const

/** Avatar rond. Décoratif : le nom est toujours écrit à côté ou porté par le lien. */
export function Avatar({ name, color, config, onboarded, size = 'md' }: Props) {
  // La config vient de la base (la sienne ou celle d'un ami) : on la valide toujours.
  const uri = useMemo(() => {
    const safe = sanitizeAvatarConfig(config)
    return safe ? renderAvatar(safe) : null
  }, [config])

  return (
    <span className={`${styles.avatar} ${styles[size]}`} style={{ background: color }} aria-hidden="true">
      {uri ? (
        <img className={styles.image} src={uri} alt="" draggable={false} />
      ) : onboarded ? (
        initials(name)
      ) : (
        <ProfileIcon size={ICON_SIZE[size]} />
      )}
    </span>
  )
}

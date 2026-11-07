import { useMemo, useState } from 'react'
import { avatarBackground, joyful, renderAvatar, sanitizeAvatarConfig } from '../lib/avatar'
import { initials } from '../lib/people'
import styles from './Avatar.module.css'
import { ProfileIcon } from './icons'

type Props = {
  name: string
  /** profiles.avatar_color : fond par défaut si la config n'en choisit pas. */
  color: string
  /** profiles.avatar_config : avatar du créateur, prioritaire (validé avant le rendu). */
  config?: unknown
  /** profiles.onboarded : sans avatar créé, une icône de profil remplace les initiales tant que false. */
  onboarded: boolean
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'xxl'
  /** Mon avatar : anneau --accent, et petit rebond au toucher. */
  me?: boolean
  /** Expression imposée le temps d'un écran (« Retrouvés ! »), sans modifier la config. */
  expression?: 'joyful'
  /** Respiration douce (attente d'une réponse). */
  breathing?: boolean
}

const ICON_SIZE = { sm: 22, md: 28, lg: 32, xl: 44, xxl: 64 } as const

/** Avatar rond. Décoratif : le nom est toujours écrit à côté ou porté par le lien. */
export function Avatar({ name, color, config, onboarded, size = 'md', me = false, expression, breathing = false }: Props) {
  // La config vient de la base (la sienne ou celle d'un ami) : on la valide toujours.
  const uri = useMemo(() => {
    const safe = sanitizeAvatarConfig(config)
    if (!safe) return null
    return renderAvatar(expression === 'joyful' ? joyful(safe) : safe)
  }, [config, expression])
  const background = useMemo(() => avatarBackground(config, color), [config, color])
  const [bounce, setBounce] = useState(0)

  const classes = [styles.avatar, styles[size], me ? styles.me : '', breathing ? styles.breathing : '', bounce ? styles.bounce : '']
  return (
    <span
      key={bounce}
      className={classes.filter(Boolean).join(' ')}
      style={{ background }}
      aria-hidden="true"
      onPointerDown={me ? () => setBounce((n) => n + 1) : undefined}
    >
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

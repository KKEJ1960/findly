import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { OpenSearch } from '../lib/api'
import { firstName } from '../lib/people'
import styles from './FindCTA.module.css'
import { PlusIcon, TargetIcon } from './icons'

type Props = {
  openSearch: OpenSearch | null
  hasFriends: boolean
  onStart: () => void
  className?: string
}

/**
 * Action principale de l'accueil, selon la situation :
 * recherche en cours → la reprendre ; aucun pote → en ajouter un ; sinon → lancer une recherche.
 */
export function FindCTA({ openSearch, hasFriends, onStart, className = '' }: Props) {
  const content = (icon: ReactNode, title: string, subtitle: string) => (
    <>
      <span className={styles.icon}>{icon}</span>
      <span className={styles.text}>
        <span className={styles.title}>{title}</span>
        <span className={styles.subtitle}>{subtitle}</span>
      </span>
    </>
  )

  if (openSearch) {
    return (
      <Link to={`/recherche/${openSearch.session.id}`} className={`${styles.cta} ${className}`}>
        {content(
          <TargetIcon size={26} />,
          `Reprendre la recherche avec ${firstName(openSearch.friend.display_name)}`,
          'Ta recherche est toujours en cours',
        )}
      </Link>
    )
  }

  if (!hasFriends) {
    return (
      <Link to="/ajouter" className={`${styles.cta} ${className}`}>
        {content(<PlusIcon size={26} />, 'Ajoute ton premier pote', 'Il faut être deux pour se retrouver')}
      </Link>
    )
  }

  return (
    <button type="button" className={`${styles.cta} ${className}`} onClick={onStart}>
      {content(<TargetIcon size={26} />, 'Retrouver quelqu’un', 'Choisis un pote et lance la recherche')}
    </button>
  )
}

import type { ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { ChevronLeftIcon } from './icons'
import styles from './PageHeader.module.css'

type Props = {
  title: string
  /** Page de repli si l'historique est vide (lien ouvert directement). */
  backTo?: string
  /** Actions à droite du titre. */
  actions?: ReactNode
}

/** En-tête de page : retour, titre, actions. */
export function PageHeader({ title, backTo = '/', actions }: Props) {
  const navigate = useNavigate()
  const back = () => {
    if (window.history.state?.idx > 0) navigate(-1)
    else navigate(backTo, { replace: true })
  }

  return (
    <header className={styles.header}>
      <button type="button" className={styles.back} onClick={back} aria-label="Retour">
        <ChevronLeftIcon />
      </button>
      <h1 className={styles.title}>{title}</h1>
      <div className={styles.actions}>{actions}</div>
    </header>
  )
}

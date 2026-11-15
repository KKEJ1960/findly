import { useState } from 'react'
import ui from '../pages/ui.module.css'
import { CloseIcon } from './icons'
import { Sheet } from './Sheet'
import styles from './DismissShared.module.css'

type Props = {
  placeName: string
  /** Prénom de l'ami qui l'a partagé (null : inconnu). */
  owner: string | null
  /** 'card' : pastille sur le tampon ; 'hero' : bouton rond sur la photo de la fiche. */
  variant?: 'card' | 'hero'
  className?: string
  onDismiss: () => Promise<void>
}

/**
 * La croix d'un lieu partagé : « ni y aller, ni l'enregistrer ». Une confirmation
 * douce (personne n'est prévenu), puis le lieu disparaît.
 */
export function DismissShared({ placeName, owner, variant = 'card', className = '', onDismiss }: Props) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const confirm = async () => {
    setBusy(true)
    setError(null)
    try {
      await onDismiss()
      setOpen(false)
    } catch {
      setError('Impossible de retirer ce lieu. Réessaie.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        className={`${styles.cross} ${variant === 'hero' ? styles.hero : styles.card} ${className}`}
        aria-label={`Ignorer « ${placeName} »`}
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()
          setOpen(true)
        }}
      >
        <CloseIcon size={variant === 'hero' ? 20 : 16} />
      </button>

      <Sheet open={open} title="Pas pour toi ?" onClose={() => setOpen(false)}>
        <div className={styles.body}>
          <p className={styles.text}>
            « {placeName} » disparaîtra de tes lieux partagés.
            <span>{owner ? `${owner} n’en saura rien.` : 'Personne n’est prévenu.'}</span>
          </p>
          <button type="button" className={`${ui.primary} ${ui.full}`} disabled={busy} onClick={() => void confirm()}>
            {busy ? '…' : 'Retirer ce lieu'}
          </button>
          <button type="button" className={`${ui.secondary} ${ui.full}`} disabled={busy} onClick={() => setOpen(false)}>
            Le garder
          </button>
          {error && (
            <p className={ui.error} role="alert">
              {error}
            </p>
          )}
        </div>
      </Sheet>
    </>
  )
}

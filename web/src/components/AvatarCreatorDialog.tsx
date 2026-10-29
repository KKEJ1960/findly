import { lazy, Suspense, useEffect, useRef } from 'react'
import type { AvatarConfig } from '../lib/avatar'
import styles from './AvatarCreatorDialog.module.css'
import { CreatorSkeleton } from './PageSkeleton'

// Le créateur (grilles, onglets, couleurs) n'est chargé qu'à l'ouverture ;
// le rendu des avatars, lui, est dans le bundle principal.
const AvatarCreator = lazy(() => import('./AvatarCreator').then((m) => ({ default: m.AvatarCreator })))

type Props = {
  open: boolean
  initial: AvatarConfig
  color: string
  onSave: (config: AvatarConfig, color: string) => void
  onClose: () => void
}

/** Créateur d'avatar en plein écran (<dialog> natif : focus piégé, Échap annule). */
export function AvatarCreatorDialog({ open, initial, color, onSave, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-label="Créer mon avatar"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      {/* Remonté à chaque ouverture : repart de l'avatar actuel, historique vide. */}
      {open && (
        <Suspense fallback={<CreatorSkeleton />}>
          <AvatarCreator
            initial={initial}
            color={color}
            saveLabel="Valider mon avatar"
            onSave={(config, color) => {
              onSave(config, color)
              onClose()
            }}
            onCancel={onClose}
          />
        </Suspense>
      )}
    </dialog>
  )
}

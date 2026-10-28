import { lazy, Suspense, useEffect, useRef } from 'react'
import type { GuidedProgress } from '../hooks/useGuidedAvatar'
import type { AvatarConfig } from '../lib/avatar'
import styles from './AvatarCreatorDialog.module.css'
import { CreatorSkeleton } from './PageSkeleton'

// Chargé à l'ouverture seulement (même morceau que le créateur).
const GuidedAvatarCreator = lazy(() =>
  import('./GuidedAvatarCreator').then((m) => ({ default: m.GuidedAvatarCreator })),
)

type Props = {
  open: boolean
  /** Progression gardée même fenêtre fermée : on reprend à la même étape. */
  progress: GuidedProgress | null
  color: string
  onProgress: (progress: GuidedProgress) => void
  onDone: (config: AvatarConfig) => void
  onQuit: () => void
}

/** Parcours guidé en plein écran. */
export function GuidedAvatarDialog({ open, progress, color, onProgress, onDone, onQuit }: Props) {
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
      aria-label="Créer mon avatar pas à pas"
      onCancel={(event) => {
        event.preventDefault()
        onQuit()
      }}
    >
      {open && progress && (
        <Suspense fallback={<CreatorSkeleton />}>
          <GuidedAvatarCreator progress={progress} color={color} onProgress={onProgress} onDone={onDone} onQuit={onQuit} />
        </Suspense>
      )}
    </dialog>
  )
}

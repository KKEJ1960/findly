import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ApiError, createSearch, type Friend } from '../lib/api'
import { firstName } from '../lib/people'
import { Avatar } from './Avatar'
import styles from './FriendPickerSheet.module.css'
import { CloseIcon } from './icons'

type Props = {
  open: boolean
  friends: Friend[]
  /** Pote déjà choisi (depuis la rangée « Mes potes ») : on demande confirmation. */
  confirmFriend: Friend | null
  onClose: () => void
}

function errorMessage(err: unknown): string {
  if (err instanceof ApiError && err.details) return err.details
  return 'Impossible de lancer la recherche. Réessaie dans un instant.'
}

/** Feuille du bas : choisir un pote (ou confirmer) puis lancer la recherche. */
export function FriendPickerSheet({ open, friends, confirmFriend, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const navigate = useNavigate()
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // <dialog> natif : piège le focus, Échap ferme, fond inerte.
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  const close = () => {
    if (pending) return
    setError(null)
    onClose()
  }

  const start = async (friend: Friend) => {
    setPending(friend.id)
    setError(null)
    try {
      const session = await createSearch(friend.id)
      onClose()
      navigate(`/recherche/${session.id}`)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setPending(null)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className={styles.sheet}
      aria-labelledby="picker-title"
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close() // clic sur le fond
      }}
    >
      <div className={styles.panel}>
        <div className={styles.handle} aria-hidden="true" />
        <div className={styles.header}>
          <h2 id="picker-title" className={styles.title}>
            {confirmFriend ? `Rechercher ${firstName(confirmFriend.display_name)} ?` : 'Qui veux-tu retrouver ?'}
          </h2>
          <button type="button" className={styles.close} onClick={close} aria-label="Fermer">
            <CloseIcon size={22} />
          </button>
        </div>

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        {confirmFriend ? (
          <div className={styles.confirm}>
            <Avatar
              name={confirmFriend.display_name}
              color={confirmFriend.avatar_color}
              config={confirmFriend.avatar_config}
              onboarded={confirmFriend.onboarded}
              size="lg"
            />
            <p className={styles.confirmText}>
              {firstName(confirmFriend.display_name)} recevra une notification et pourra accepter de partager sa position.
            </p>
            <button
              type="button"
              className={styles.primary}
              onClick={() => void start(confirmFriend)}
              disabled={pending !== null}
            >
              {pending ? 'Lancement…' : 'Lancer la recherche'}
            </button>
            <button type="button" className={styles.secondary} onClick={close} disabled={pending !== null}>
              Annuler
            </button>
          </div>
        ) : friends.length === 0 ? (
          <div className={styles.confirm}>
            <p className={styles.confirmText}>Ajoute d’abord un pote pour pouvoir le retrouver.</p>
            <Link to="/ajouter" className={styles.primary} onClick={onClose}>
              Ajouter un pote
            </Link>
          </div>
        ) : (
          <ul className={styles.list}>
            {friends.map((friend) => (
              <li key={friend.id}>
                <button
                  type="button"
                  className={styles.friend}
                  onClick={() => void start(friend)}
                  disabled={pending !== null}
                  aria-busy={pending === friend.id}
                >
                  <Avatar
                    name={friend.display_name}
                    color={friend.avatar_color}
                    config={friend.avatar_config}
                    onboarded={friend.onboarded}
                    size="sm"
                  />
                  <span className={styles.friendName}>{friend.display_name}</span>
                  {pending === friend.id && <span className={styles.friendStatus}>Lancement…</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </dialog>
  )
}

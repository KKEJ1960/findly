import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useMyFriends } from '../hooks/useMyFriends'
import { firstName } from '../lib/people'
import { listShares, sharePlace, unsharePlace, type Place } from '../lib/places'
import ui from '../pages/ui.module.css'
import { Avatar } from './Avatar'
import { CheckIcon } from './icons'
import { Sheet } from './Sheet'
import styles from './SharePlaceSheet.module.css'

type Props = { open: boolean; place: Place; userId: string | null; onClose: () => void }

/** « Bianca, Chris et Dana » ; « Bianca ». */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}`
}

/** Partager un lieu avec des amis (dans l'appli seulement) et retirer un partage. */
export function SharePlaceSheet({ open, place, userId, onClose }: Props) {
  const { friends } = useMyFriends(open ? userId : null)
  const [shared, setShared] = useState<string[] | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setSelected([])
    setMessage(null)
    setError(null)
    listShares(place.id)
      .then(setShared)
      .catch(() => setShared([]))
  }, [open, place.id])

  const recipients = (friends ?? []).filter((f) => shared?.includes(f.id))
  const candidates = (friends ?? []).filter((f) => !shared?.includes(f.id))
  const chosen = candidates.filter((f) => selected.includes(f.id))
  const chosenNames = chosen.map((f) => firstName(f.display_name))

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))

  const share = async () => {
    setBusy('share')
    setError(null)
    try {
      await sharePlace(place.id, selected)
      setShared((s) => [...(s ?? []), ...selected])
      setMessage(`Partagé avec ${joinNames(chosenNames)} !`)
      setSelected([])
    } catch {
      setError('Partage impossible. Vérifie que vous êtes toujours amis, puis réessaie.')
    } finally {
      setBusy(null)
    }
  }

  const unshare = async (friendId: string) => {
    setBusy(friendId)
    setError(null)
    try {
      await unsharePlace(place.id, friendId)
      setShared((s) => (s ?? []).filter((x) => x !== friendId))
      setMessage(null)
    } catch {
      setError('Impossible de retirer le partage. Réessaie.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <Sheet open={open} title="Partager ce lieu" onClose={onClose}>
      <div className={styles.body}>
        {friends === null || shared === null ? (
          <p className={ui.muted}>Chargement…</p>
        ) : friends.length === 0 ? (
          <div className={styles.empty}>
            <p>Ajoute d’abord un pote pour lui partager tes lieux.</p>
            <Link to="/ajouter" className={ui.primary}>
              Ajouter un pote
            </Link>
          </div>
        ) : (
          <>
            {candidates.length > 0 && (
              <section className={styles.section}>
                <h3 className={styles.heading}>Avec qui ?</h3>
                <ul className={styles.grid}>
                  {candidates.map((f) => {
                    const on = selected.includes(f.id)
                    return (
                      <li key={f.id}>
                        <button type="button" className={styles.friend} aria-pressed={on} onClick={() => toggle(f.id)}>
                          <span className={styles.avatarWrap}>
                            <Avatar name={f.display_name} color={f.avatar_color} config={f.avatar_config} onboarded={f.onboarded} size="md" />
                            {on && (
                              <span className={styles.check} aria-hidden="true">
                                <CheckIcon size={14} />
                              </span>
                            )}
                          </span>
                          <span className={styles.friendName}>{firstName(f.display_name)}</span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )}

            {chosen.length > 0 && (
              <p className={styles.warning} role="note">
                {joinNames(chosenNames)} {chosen.length > 1 ? 'verront' : 'verra'} la position exacte de ce lieu et ses photos, qui peuvent
                contenir leur localisation.
              </p>
            )}
            {chosen.length > 0 && (
              <button type="button" className={`${ui.primary} ${ui.full}`} disabled={busy !== null} onClick={() => void share()}>
                {busy === 'share' ? 'Partage…' : `Partager avec ${joinNames(chosenNames)}`}
              </button>
            )}
            {message && (
              <p className={styles.success} role="status">
                {message}
              </p>
            )}
            {error && (
              <p className={ui.error} role="alert">
                {error}
              </p>
            )}

            <section className={styles.section}>
              <h3 className={styles.heading}>Déjà partagé avec</h3>
              {recipients.length === 0 ? (
                <p className={ui.muted}>Personne pour l’instant : ce lieu est privé.</p>
              ) : (
                <ul className={styles.list}>
                  {recipients.map((f) => (
                    <li key={f.id} className={styles.row}>
                      <Avatar name={f.display_name} color={f.avatar_color} config={f.avatar_config} onboarded={f.onboarded} size="sm" />
                      <span className={styles.rowName}>{firstName(f.display_name)}</span>
                      <button type="button" className={ui.secondary} disabled={busy !== null} onClick={() => void unshare(f.id)}>
                        {busy === f.id ? '…' : 'Retirer le partage'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </Sheet>
  )
}

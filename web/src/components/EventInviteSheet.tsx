import { useState } from 'react'
import { Link } from 'react-router'
import { useMyFriends } from '../hooks/useMyFriends'
import { ApiError } from '../lib/api'
import { inviteToEvent, type EventInviteRow, type EventRow } from '../lib/events'
import { firstName } from '../lib/people'
import ui from '../pages/ui.module.css'
import { Avatar } from './Avatar'
import { CheckIcon } from './icons'
import { Sheet } from './Sheet'
import styles from './SharePlaceSheet.module.css'

type Props = {
  open: boolean
  event: EventRow
  userId: string | null
  /** Invitations déjà envoyées pour cet événement. */
  sent: EventInviteRow[]
  onClose: () => void
  onSent: () => void
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}`
}

/** « Viens avec moi » : inviter des amis à un événement (remonté à chaque ouverture : état neuf). */
export function EventInviteSheet({ open, event, userId, sent, onClose, onSent }: Props) {
  const { friends } = useMyFriends(open ? userId : null)
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const already = new Set(sent.map((i) => i.to_id))
  const candidates = (friends ?? []).filter((f) => !already.has(f.id))
  const chosen = candidates.filter((f) => selected.includes(f.id))
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))

  const send = async () => {
    setBusy(true)
    setError(null)
    try {
      await inviteToEvent(event.id, selected)
      setMessage(`Invitation envoyée à ${joinNames(chosen.map((f) => firstName(f.display_name)))} !`)
      setSelected([])
      onSent()
    } catch (err) {
      setError(err instanceof ApiError && err.details ? err.details : 'Invitation impossible. Réessaie.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} title="Viens avec moi !" onClose={onClose}>
      <div className={styles.body}>
        {friends === null ? (
          <p className={ui.muted}>Chargement…</p>
        ) : friends.length === 0 ? (
          <div className={styles.empty}>
            <p>Ajoute d’abord un pote pour l’inviter.</p>
            <Link to="/ajouter" className={ui.primary}>
              Ajouter un pote
            </Link>
          </div>
        ) : (
          <>
            {candidates.length === 0 ? (
              <p className={ui.muted}>Tous tes potes sont déjà invités.</p>
            ) : (
              <section className={styles.section}>
                <h3 className={styles.heading}>Qui tu emmènes ?</h3>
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
              <button type="button" className={`${ui.primary} ${ui.full}`} disabled={busy} onClick={() => void send()}>
                {busy ? 'Envoi…' : `Inviter ${joinNames(chosen.map((f) => firstName(f.display_name)))}`}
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
          </>
        )}
      </div>
    </Sheet>
  )
}

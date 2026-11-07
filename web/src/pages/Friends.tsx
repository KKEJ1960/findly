import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Avatar } from '../components/Avatar'
import { PageHeader } from '../components/PageHeader'
import { ReportForm } from '../components/ReportForm'
import { Sheet } from '../components/Sheet'
import { Switch } from '../components/Switch'
import { useFriendRequestCount } from '../hooks/useFriendRequestCount'
import { useMyFriends } from '../hooks/useMyFriends'
import { ApiError, blockUser, createSearch, removeFriend, setFriendAutoSearch, type Friend } from '../lib/api'
import { firstName } from '../lib/people'
import { useSession } from '../session/useSession'
import ui from './ui.module.css'

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError && err.details ? err.details : fallback
}

/** /amis : mes potes, recherche, et options par ami. */
export default function Friends() {
  const session = useSession()
  const userId = session.user?.id ?? null
  const { friends, error, reload } = useMyFriends(userId)
  const requestCount = useFriendRequestCount()
  const navigate = useNavigate()
  const [menuFor, setMenuFor] = useState<Friend | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [searching, setSearching] = useState<string | null>(null)

  const search = async (friend: Friend) => {
    setSearching(friend.id)
    setMessage(null)
    try {
      const created = await createSearch(friend.id)
      navigate(`/recherche/${created.id}`)
    } catch (err) {
      setMessage(errorText(err, 'Impossible de lancer la recherche.'))
    } finally {
      setSearching(null)
    }
  }

  return (
    <div className={`${ui.page} ${ui.tabPage}`}>
      <PageHeader
        title="Mes potes"
        actions={
          <Link to="/ajouter" className={ui.small}>
            Ajouter
          </Link>
        }
      />
      <main className={ui.content}>
        <Link to="/amis/demandes" className={ui.secondary}>
          Demandes d’ami reçues {requestCount > 0 && <span className={ui.badge}>{requestCount}</span>}
        </Link>

        {message && (
          <p className={ui.error} role="alert">
            {message}
          </p>
        )}
        {error && (
          <p className={ui.error} role="alert">
            Impossible de charger tes potes.
          </p>
        )}

        {friends === null ? (
          <p className={ui.muted}>Chargement…</p>
        ) : friends.length === 0 ? (
          <p className={ui.empty}>Tu n’as pas encore de pote. Ajoute-en un avec son pseudo.</p>
        ) : (
          <ul className={ui.list}>
            {friends.map((friend) => (
              <li key={friend.id} className={ui.row}>
                <Avatar
                  name={friend.display_name}
                  color={friend.avatar_color}
                  config={friend.avatar_config}
                  onboarded={friend.onboarded}
                />
                <span className={ui.rowText}>
                  <span className={ui.rowTitle}>{firstName(friend.display_name)}</span>
                  {friend.username && <span className={ui.rowMeta}>@{friend.username}</span>}
                  {friend.foundCount !== null && (
                    <span className={ui.rowMeta}>
                      Retrouvés {friend.foundCount} fois
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  className={ui.small}
                  onClick={() => void search(friend)}
                  disabled={searching !== null}
                  aria-label={`Chercher ${friend.display_name}`}
                >
                  {searching === friend.id ? '…' : 'Chercher'}
                </button>
                <button
                  type="button"
                  className={ui.iconButton}
                  onClick={() => setMenuFor(friend)}
                  aria-label={`Options pour ${friend.display_name}`}
                >
                  ⋯
                </button>
              </li>
            ))}
          </ul>
        )}
      </main>

      <FriendMenu friend={menuFor} onClose={() => setMenuFor(null)} onChanged={() => void reload()} />
    </div>
  )
}

type Confirm = 'remove' | 'block' | 'report' | null

/** Options d'un ami : recherche sans demander, supprimer, bloquer (avec confirmation). */
function FriendMenu({ friend, onClose, onChanged }: { friend: Friend | null; onClose: () => void; onChanged: () => void }) {
  const [confirm, setConfirm] = useState<Confirm>(null)
  const [allow, setAllow] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const close = () => {
    setConfirm(null)
    setAllow(null)
    setError(null)
    onClose()
  }
  if (!friend) return <Sheet open={false} title="" onClose={close}>{null}</Sheet>

  const name = firstName(friend.display_name)
  const allowValue = allow ?? friend.allowAutoSearch

  const toggleAllow = async (value: boolean) => {
    setAllow(value)
    setError(null)
    try {
      await setFriendAutoSearch(friend.id, value)
      onChanged()
    } catch (err) {
      setAllow(!value)
      setError(errorText(err, 'Réglage non enregistré.'))
    }
  }

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
      onChanged()
      close()
    } catch (err) {
      setError(errorText(err, 'Action impossible pour le moment.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open title={friend.display_name} onClose={close}>
      {/* Fiche de l'ami : pseudo et bio. */}
      {(friend.username || friend.bio) && (
        <div className={ui.section}>
          {friend.username && <p className={ui.muted}>@{friend.username}</p>}
          {friend.bio && <p>{friend.bio}</p>}
        </div>
      )}
      {error && (
        <p className={ui.error} role="alert">
          {error}
        </p>
      )}
      {confirm === null ? (
        <>
          <Switch
            label="Peut me chercher sans demander"
            hint={`Quand ${name} lance une recherche, tu es visible tout de suite. Tu es toujours prévenu.`}
            checked={allowValue}
            onChange={(value) => void toggleAllow(value)}
          />
          <div className={ui.actions}>
            <button type="button" className={ui.secondary} onClick={() => setConfirm('remove')}>
              Supprimer
            </button>
            <button type="button" className={ui.danger} onClick={() => setConfirm('block')}>
              Bloquer
            </button>
            <button type="button" className={ui.secondary} onClick={() => setConfirm('report')}>
              Signaler
            </button>
          </div>
        </>
      ) : confirm === 'report' ? (
        <ReportForm
          userId={friend.id}
          name={name}
          onCancel={() => setConfirm(null)}
          onDone={(blocked) => {
            if (blocked) onChanged()
            close()
          }}
        />
      ) : (
        <>
          <p>
            {confirm === 'remove'
              ? `Retirer ${name} de tes potes ? Aucune notification ne sera envoyée.`
              : `Bloquer ${name} ? Plus aucune recherche, demande d’ami ni recherche par pseudo ne sera possible entre vous.`}
          </p>
          <div className={ui.actions}>
            <button
              type="button"
              className={confirm === 'block' ? ui.danger : ui.secondary}
              disabled={busy}
              onClick={() => void run(() => (confirm === 'block' ? blockUser(friend.id) : removeFriend(friend.id)))}
            >
              {confirm === 'block' ? 'Bloquer' : 'Supprimer'}
            </button>
            <button type="button" className={ui.secondary} disabled={busy} onClick={() => setConfirm(null)}>
              Annuler
            </button>
          </div>
        </>
      )}
    </Sheet>
  )
}

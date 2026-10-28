import { useCallback, useEffect, useState } from 'react'
import { Avatar } from '../components/Avatar'
import { PageHeader } from '../components/PageHeader'
import { notifyFriendRequestsChanged } from '../hooks/useFriendRequestCount'
import { useMySettings } from '../hooks/useMySettings'
import {
  acceptFriendRequest,
  declineFriendRequest,
  listIncomingFriendRequests,
  type IncomingFriendRequest,
} from '../lib/api'
import { firstName } from '../lib/people'
import { supabase } from '../lib/supabase'
import { useSession } from '../session/useSession'
import ui from './ui.module.css'

/** /amis/demandes : demandes d'ami reçues. Un refus n'est jamais signalé à l'envoyeur. */
export default function FriendRequests() {
  const session = useSession()
  const userId = session.user?.id ?? null
  const { settings } = useMySettings(userId)
  const [requests, setRequests] = useState<IncomingFriendRequest[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    if (!userId) return
    try {
      setRequests(await listIncomingFriendRequests(userId))
    } catch {
      setError('Impossible de charger les demandes.')
      setRequests((prev) => prev ?? [])
    }
  }, [userId])

  useEffect(() => {
    if (!userId) return
    void reload()
    const channel = supabase
      .channel(`friend-requests-page:${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships', filter: `addressee_id=eq.${userId}` }, () =>
        void reload(),
      )
      .subscribe()
    return () => void supabase.removeChannel(channel)
  }, [userId, reload])

  const done = (friendshipId: string) => {
    setRequests((prev) => prev?.filter((r) => r.friendshipId !== friendshipId) ?? null)
    notifyFriendRequestsChanged()
  }

  return (
    <div className={ui.page}>
      <PageHeader title="Demandes d’ami" backTo="/amis" />
      <main className={ui.content}>
        {error && (
          <p className={ui.error} role="alert">
            {error}
          </p>
        )}
        {requests === null ? (
          <p className={ui.muted}>Chargement…</p>
        ) : requests.length === 0 ? (
          <p className={ui.empty}>Aucune demande en attente.</p>
        ) : (
          <ul className={ui.list}>
            {requests.map((request) => (
              <RequestRow
                key={request.friendshipId}
                request={request}
                defaultAllow={settings?.default_allow_auto_search ?? false}
                onDone={() => done(request.friendshipId)}
              />
            ))}
          </ul>
        )}
      </main>
    </div>
  )
}

function RequestRow({
  request,
  defaultAllow,
  onDone,
}: {
  request: IncomingFriendRequest
  defaultAllow: boolean
  onDone: () => void
}) {
  // Préremplie avec mon réglage « les nouveaux potes peuvent me chercher sans demander ».
  const [allow, setAllow] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { from } = request
  const allowValue = allow ?? defaultAllow

  const act = async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
      onDone()
    } catch {
      setError('Action impossible pour le moment.')
      setBusy(false)
    }
  }

  return (
    <li className={`${ui.row} ${ui.stackedRow}`}>
      <div className={ui.rowLine}>
        <Avatar name={from.display_name} color={from.avatar_color} config={from.avatar_config} onboarded={from.onboarded} />
        <span className={ui.rowText}>
          <span className={ui.rowTitle}>{firstName(from.display_name)} veut être ton pote</span>
          {from.username && <span className={ui.rowMeta}>@{from.username}</span>}
        </span>
      </div>
      <label className={ui.checkbox}>
        <input type="checkbox" checked={allowValue} onChange={(event) => setAllow(event.target.checked)} />
        Peut me chercher sans demander
      </label>
      {error && (
        <p className={ui.error} role="alert">
          {error}
        </p>
      )}
      <div className={ui.actions}>
        <button
          type="button"
          className={ui.small}
          disabled={busy}
          onClick={() => void act(() => acceptFriendRequest(request.friendshipId, allowValue))}
        >
          Accepter
        </button>
        <button
          type="button"
          className={ui.secondary}
          disabled={busy}
          onClick={() => void act(() => declineFriendRequest(request.friendshipId))}
        >
          Refuser
        </button>
      </div>
    </li>
  )
}

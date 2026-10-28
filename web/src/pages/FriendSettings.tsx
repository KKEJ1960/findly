import { useState } from 'react'
import { PageHeader } from '../components/PageHeader'
import { Switch } from '../components/Switch'
import { useMyFriends } from '../hooks/useMyFriends'
import { setFriendAutoSearch } from '../lib/api'
import { firstName } from '../lib/people'
import { useSession } from '../session/useSession'
import ui from './ui.module.css'

/** /parametres/amis : « peut me chercher sans demander », pour chaque pote. */
export default function FriendSettings() {
  const session = useSession()
  const { friends, reload } = useMyFriends(session.user?.id ?? null)
  const [overrides, setOverrides] = useState<Record<string, boolean>>({})
  const [error, setError] = useState<string | null>(null)

  const toggle = async (friendId: string, value: boolean) => {
    setOverrides((prev) => ({ ...prev, [friendId]: value }))
    setError(null)
    try {
      await setFriendAutoSearch(friendId, value)
      await reload()
    } catch {
      setOverrides((prev) => ({ ...prev, [friendId]: !value }))
      setError('Réglage non enregistré, réessaie.')
    }
  }

  return (
    <div className={ui.page}>
      <PageHeader title="Réglages par ami" backTo="/parametres" />
      <main className={ui.content}>
        <p className={ui.muted}>
          Ces potes voient ta position dès qu’ils lancent une recherche, sans attendre ton accord. Tu es toujours prévenu et
          tu peux arrêter à tout moment.
        </p>
        {error && (
          <p className={ui.error} role="alert">
            {error}
          </p>
        )}
        {friends === null ? (
          <p className={ui.muted}>Chargement…</p>
        ) : friends.length === 0 ? (
          <p className={ui.empty}>Tu n’as pas encore de pote.</p>
        ) : (
          <div className={ui.card}>
            {friends.map((friend) => (
              <Switch
                key={friend.id}
                label={firstName(friend.display_name)}
                hint={friend.username ? `@${friend.username} peut me chercher sans demander` : 'Peut me chercher sans demander'}
                checked={overrides[friend.id] ?? friend.allowAutoSearch}
                onChange={(value) => void toggle(friend.id, value)}
              />
            ))}
          </div>
        )}
      </main>
    </div>
  )
}

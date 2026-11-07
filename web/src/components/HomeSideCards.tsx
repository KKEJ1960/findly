import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useMySettings } from '../hooks/useMySettings'
import { useNow } from '../hooks/useNow'
import {
  acceptFriendRequest,
  acceptSearch,
  declineFriendRequest,
  listIncomingFriendRequests,
  listRecentActivity,
  refuseSearch,
  type Activity,
  type Friend,
  type IncomingFriendRequest,
  type OpenSearch,
} from '../lib/api'
import { formatCountdown } from '../lib/geo'
import { firstName } from '../lib/people'
import { timeAgo } from '../lib/time'
import ui from '../pages/ui.module.css'
import { useRealtime } from '../realtime/useRealtime'
import { Avatar } from './Avatar'
import styles from './HomeSideCards.module.css'
import { Illustration } from './Illustration'

function activityText(a: Activity): string {
  const name = firstName(a.peer.display_name)
  switch (a.kind) {
    case 'friend':
      return a.mine ? `${name} a accepté ta demande d’ami` : `Tu es maintenant pote avec ${name}`
    case 'found':
      return `Retrouvés avec ${name} !`
    case 'refused':
      return a.mine ? `${name} n’a pas accepté ta recherche` : `Tu as refusé la recherche de ${name}`
    case 'expired':
      if (a.accepted) return `Partage avec ${name} terminé (durée écoulée)`
      return a.mine ? `${name} n’a pas répondu à ta recherche` : `Tu n’as pas répondu à ${name}`
  }
}

/** Accueil sur ordinateur, colonne de gauche : recherche en cours, retrouvailles, activités. */
export function HomeSideCards({ userId, friends, openSearch }: { userId: string | null; friends: Friend[] | null; openSearch: OpenSearch | null }) {
  const { friendshipsVersion, searchesVersion, incomingSearch, refreshFriendRequests } = useRealtime()
  const { settings } = useMySettings(userId)
  const navigate = useNavigate()
  const now = useNow(30_000)
  const [activity, setActivity] = useState<Activity[] | null>(null)
  const [requests, setRequests] = useState<IncomingFriendRequest[]>([])
  const [busy, setBusy] = useState<string | null>(null)

  const reload = useCallback(async () => {
    if (!userId) return
    try {
      const [a, r] = await Promise.all([listRecentActivity(userId), listIncomingFriendRequests(userId)])
      setActivity(a)
      setRequests(r)
    } catch {
      setActivity((prev) => prev ?? [])
    }
  }, [userId])

  useEffect(() => {
    void reload()
  }, [reload, friendshipsVersion, searchesVersion])

  const act = async (key: string, action: () => Promise<unknown>, after?: () => void) => {
    setBusy(key)
    try {
      await action()
      refreshFriendRequests()
      after?.()
      await reload()
    } finally {
      setBusy(null)
    }
  }

  // Retrouvailles : seuls les compteurs que les potes laissent voir.
  const counted = (friends ?? []).filter((f) => (f.foundCount ?? 0) > 0)
  const total = counted.reduce((sum, f) => sum + (f.foundCount ?? 0), 0)
  const best = counted.reduce<Friend | null>((top, f) => (!top || (f.foundCount ?? 0) > (top.foundCount ?? 0) ? f : top), null)

  const activePeer = openSearch ? friends?.find((f) => f.id === openSearch.friend.id) : undefined
  const remaining = openSearch ? new Date(openSearch.session.expires_at).getTime() - now : 0

  return (
    <div className={styles.cards}>
      {openSearch && (
        <Link to={`/recherche/${openSearch.session.id}`} className={styles.active}>
          {activePeer && (
            <Avatar name={activePeer.display_name} color={activePeer.avatar_color} config={activePeer.avatar_config} onboarded={activePeer.onboarded} size="lg" />
          )}
          <span className={styles.activeText}>
            <span className={styles.activeTitle}>
              {openSearch.session.status === 'active'
                ? `Recherche en cours avec ${firstName(openSearch.friend.display_name)}`
                : `On attend ${firstName(openSearch.friend.display_name)}…`}
            </span>
            <span className={styles.activeMeta}>
              {openSearch.session.status === 'active' ? `Encore ${formatCountdown(remaining)}` : 'Demande envoyée'}
            </span>
          </span>
          <span className={styles.resume}>Reprendre</span>
        </Link>
      )}

      <section className={styles.card} aria-labelledby="found-title">
        <h2 id="found-title" className={styles.title}>
          Tes retrouvailles
        </h2>
        {friends === null ? null : total === 0 || !best ? (
          <div className={styles.empty}>
            <Illustration name="empty-friends" fallback="blip" className={styles.emptyImage} width={120} height={120} />
            <p>Lance ta première recherche !</p>
          </div>
        ) : (
          <div className={styles.found}>
            <span className={styles.total}>
              <strong>{total}</strong>
              <span>retrouvaille{total > 1 ? 's' : ''}</span>
            </span>
            <span className={styles.best}>
              <Avatar name={best.display_name} color={best.avatar_color} config={best.avatar_config} onboarded={best.onboarded} size="md" />
              <span className={styles.bestText}>
                <span className={styles.bestLabel}>Ton pote n°1</span>
                <span className={styles.bestName}>
                  {firstName(best.display_name)} · {best.foundCount} fois
                </span>
              </span>
            </span>
          </div>
        )}
      </section>

      <section className={styles.card} aria-labelledby="activity-title">
        <h2 id="activity-title" className={styles.title}>
          Dernières activités
        </h2>
        <ul className={styles.feed}>
          {incomingSearch && (
            <li className={`${styles.item} ${styles.pending}`}>
              <Avatar name={incomingSearch.peer.display_name} color={incomingSearch.peer.avatar_color} config={incomingSearch.peer.avatar_config} onboarded={incomingSearch.peer.onboarded} size="sm" />
              <span className={styles.itemText}>
                <span>{firstName(incomingSearch.peer.display_name)} veut te retrouver</span>
                <span className={styles.itemMeta}>{timeAgo(incomingSearch.session.created_at, now)}</span>
              </span>
              <span className={styles.itemActions}>
                <button
                  type="button"
                  className={ui.small}
                  disabled={busy !== null}
                  onClick={() => void act('search', () => acceptSearch(incomingSearch.session.id), () => navigate(`/recherche/${incomingSearch.session.id}`))}
                >
                  Accepter
                </button>
                <button type="button" className={ui.secondary} disabled={busy !== null} onClick={() => void act('search', () => refuseSearch(incomingSearch.session.id))}>
                  Refuser
                </button>
              </span>
            </li>
          )}
          {requests.map((r) => (
            <li key={r.friendshipId} className={`${styles.item} ${styles.pending}`}>
              <Avatar name={r.from.display_name} color={r.from.avatar_color} config={r.from.avatar_config} onboarded={r.from.onboarded} size="sm" />
              <span className={styles.itemText}>
                <span>{firstName(r.from.display_name)} veut être ton pote</span>
                <span className={styles.itemMeta}>{timeAgo(r.createdAt, now)}</span>
              </span>
              <span className={styles.itemActions}>
                <button
                  type="button"
                  className={ui.small}
                  disabled={busy !== null}
                  onClick={() => void act(r.friendshipId, () => acceptFriendRequest(r.friendshipId, settings?.default_allow_auto_search ?? false))}
                >
                  Accepter
                </button>
                <button type="button" className={ui.secondary} disabled={busy !== null} onClick={() => void act(r.friendshipId, () => declineFriendRequest(r.friendshipId))}>
                  Refuser
                </button>
              </span>
            </li>
          ))}
          {activity?.map((a) => (
            <li key={a.id} className={styles.item}>
              <Avatar name={a.peer.display_name} color={a.peer.avatar_color} config={a.peer.avatar_config} onboarded={a.peer.onboarded} size="sm" />
              <span className={styles.itemText}>
                <span>{activityText(a)}</span>
                <span className={styles.itemMeta}>{timeAgo(a.at, now)}</span>
              </span>
            </li>
          ))}
          {activity !== null && activity.length === 0 && requests.length === 0 && !incomingSearch && (
            <li className={styles.none}>Rien de neuf pour l’instant.</li>
          )}
        </ul>
      </section>
    </div>
  )
}

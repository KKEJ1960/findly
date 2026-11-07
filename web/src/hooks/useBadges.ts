import { useCallback, useEffect, useState } from 'react'
import { listMyFriends, type Friend } from '../lib/api'
import { badgesInitialized, computeBadges, markBadgesSeen, seenBadges, type Badge } from '../lib/fun'
import { listMyPlaces, type Place } from '../lib/places'
import { EMPTY_STATS, fetchMyStats, fetchMyVisits, type MyStats } from '../lib/stats'
import { supabase } from '../lib/supabase'

/**
 * Mes badges, et ceux gagnés depuis la dernière fois (à fêter).
 * `refresh` : à rappeler après une action (fanion planté, visite, partage).
 */
export function useBadges(userId: string | null) {
  const [badges, setBadges] = useState<Badge[] | null>(null)
  const [fresh, setFresh] = useState<Badge[]>([])
  /** Données brutes, pour la page des trophées (statistiques). */
  const [data, setData] = useState<{ places: Place[]; stats: MyStats; visits: { place_id: string; visited_at: string }[]; friends: Friend[] } | null>(null)

  const refresh = useCallback(async () => {
    if (!userId) return
    try {
      const [places, shares, friends, stats, visits] = await Promise.all([
        listMyPlaces(userId),
        supabase.from('place_shares').select('place_id, shared_with'),
        listMyFriends().catch(() => []),
        fetchMyStats(userId).catch(() => EMPTY_STATS),
        fetchMyVisits().catch(() => []),
      ])
      const mine = new Set(places.map((p) => p.id))
      const rows = shares.data ?? []
      setData({ places, stats, visits, friends })
      const already = new Set(seenBadges(userId))
      const list = computeBadges({
        places,
        sharedCount: new Set(rows.filter((r) => mine.has(r.place_id)).map((r) => r.place_id)).size,
        receivedCount: rows.filter((r) => r.shared_with === userId).length,
        stats,
        friendFound: friends.map((f) => f.foundCount ?? 0),
        visits,
      }).map((b) =>
        // Un badge gagné le reste (même si un compteur redescend : partage enregistré, historique effacé…).
        !b.unlocked && already.has(b.id) ? { ...b, unlocked: true, progress: { value: b.progress.goal, goal: b.progress.goal } } : b,
      )
      setBadges(list)
      const unlocked = list.filter((b) => b.unlocked).map((b) => b.id)
      if (!badgesInitialized(userId)) {
        // Premier passage sur cet appareil : on ne fête pas tout d'un coup.
        markBadgesSeen(userId, unlocked)
        return
      }
      const seen = new Set(seenBadges(userId))
      setFresh(list.filter((b) => b.unlocked && !seen.has(b.id)))
    } catch {
      setBadges((b) => b ?? [])
    }
  }, [userId])

  useEffect(() => {
    void refresh()
  }, [refresh])

  /** Le badge a été fêté : on ne le refête plus. */
  const acknowledge = useCallback(
    (id: string) => {
      if (userId) markBadgesSeen(userId, [id])
      setFresh((f) => f.filter((b) => b.id !== id))
    },
    [userId],
  )

  return { badges, fresh, refresh, acknowledge, data }
}

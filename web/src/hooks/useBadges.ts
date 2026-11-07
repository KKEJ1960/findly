import { useCallback, useEffect, useState } from 'react'
import { listMyFriends } from '../lib/api'
import { badgesInitialized, computeBadges, markBadgesSeen, seenBadges, type Badge } from '../lib/fun'
import { listMyPlaces } from '../lib/places'
import { supabase } from '../lib/supabase'

/**
 * Mes badges, et ceux gagnés depuis la dernière fois (à fêter).
 * `refresh` : à rappeler après une action (fanion planté, visite, partage).
 */
export function useBadges(userId: string | null) {
  const [badges, setBadges] = useState<Badge[] | null>(null)
  const [fresh, setFresh] = useState<Badge[]>([])

  const refresh = useCallback(async () => {
    if (!userId) return
    try {
      const [places, shares, friends] = await Promise.all([
        listMyPlaces(userId),
        supabase.from('place_shares').select('place_id, shared_with'),
        listMyFriends().catch(() => []),
      ])
      const mine = new Set(places.map((p) => p.id))
      const rows = shares.data ?? []
      const list = computeBadges({
        places,
        sharedCount: new Set(rows.filter((r) => mine.has(r.place_id)).map((r) => r.place_id)).size,
        receivedCount: rows.filter((r) => r.shared_with === userId).length,
        foundCount: friends.reduce((sum, f) => sum + (f.foundCount ?? 0), 0),
      })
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

  return { badges, fresh, refresh, acknowledge }
}
